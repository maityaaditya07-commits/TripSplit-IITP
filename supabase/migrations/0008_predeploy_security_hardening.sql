-- ============================================================================
-- TripSplit Migration 0008: Pre-Deployment Security Hardening
-- ============================================================================
-- 1. Eliminates sole reliance on the user-settable custom GUC
--    `app.allow_owner_transfer` inside prevent_trip_owner_change().
-- 2. Restricts direct table-level UPDATE privileges on public.trips so
--    sensitive columns (`created_by`, `base_currency`, `status`, `closed_at`,
--    `itinerary_version`) cannot be mutated directly via PostgREST.
-- 3. Hardens `trips_update_admin` RLS policy and adds a BEFORE UPDATE trigger
--    blocking direct updates to archived trips or sensitive columns.
-- 4. Applies least-privilege table grants across all 11 public tables and
--    pins explicit search_path on trigger functions from 0001.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Pin explicit search_path on 0001 trigger functions
-- ----------------------------------------------------------------------------
alter function public.set_updated_at() set search_path = public, pg_temp;
alter function public.prevent_overlapping_membership_periods() set search_path = public, pg_temp;
alter function public.validate_trip_leg_stops() set search_path = public, pg_temp;

-- ----------------------------------------------------------------------------
-- 2. Harden prevent_trip_owner_change() against user-settable GUC bypass
-- ----------------------------------------------------------------------------
-- Even if a session attempts `SET LOCAL app.allow_owner_transfer = 'on'`,
-- direct updates executed as `authenticated` or `anon` are unconditionally
-- rejected because `transfer_trip_ownership()` executes under SECURITY DEFINER
-- (as the privileged function owner, never `authenticated`/`anon`).
create or replace function public.prevent_trip_owner_change()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.created_by is distinct from old.created_by then
    if current_user in ('authenticated', 'anon')
       or coalesce(current_setting('app.allow_owner_transfer', true), '') <> 'on' then
      raise exception 'forbidden: trip ownership can only be transferred via transfer_trip_ownership()';
    end if;
  end if;
  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- 3. Guard direct updates on archived trips and RPC-controlled trip fields
-- ----------------------------------------------------------------------------
create or replace function public.guard_trip_direct_updates()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if old.status = 'archived' then
    raise exception 'archived: archived trips are read-only and cannot be modified';
  end if;

  if current_user in ('authenticated', 'anon') then
    if new.base_currency is distinct from old.base_currency then
      raise exception 'forbidden: base_currency must be updated via update_trip_details()';
    end if;

    if new.status is distinct from old.status or new.closed_at is distinct from old.closed_at then
      raise exception 'forbidden: trip lifecycle status must be updated via transition_trip_status()';
    end if;

    if new.itinerary_version is distinct from old.itinerary_version then
      raise exception 'forbidden: itinerary_version is managed by itinerary RPCs';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_trips_guard_direct_updates on public.trips;
create trigger trg_trips_guard_direct_updates
  before update on public.trips
  for each row execute function public.guard_trip_direct_updates();

-- ----------------------------------------------------------------------------
-- 4. Harden trips_update_admin RLS policy & column-level UPDATE privileges
-- ----------------------------------------------------------------------------
drop policy if exists "trips_update_admin" on public.trips;
create policy "trips_update_admin"
  on public.trips for update
  to authenticated
  using (
    public.is_trip_admin(id)
    and status <> 'archived'
  )
  with check (
    public.is_trip_admin(id)
    and status <> 'archived'
    and created_by = (select t.created_by from public.trips t where t.id = trips.id)
  );

-- Revoke broad table-level UPDATE on trips and grant UPDATE only on
-- non-sensitive descriptive/schedule columns to preserve legitimate editing.
revoke update on public.trips from anon, authenticated;
grant update (name, description, origin_name, destination_name, start_date, end_date)
  on public.trips to authenticated;

-- ----------------------------------------------------------------------------
-- 5. Re-affirm atomic transfer_trip_ownership() with hardened trigger context
-- ----------------------------------------------------------------------------
create or replace function public.transfer_trip_ownership(
  p_trip_id uuid,
  p_new_owner_id uuid
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_trip public.trips%rowtype;
  v_target public.trip_members%rowtype;
  v_current_owner public.trip_members%rowtype;
begin
  if v_uid is null then
    raise exception 'unauthenticated';
  end if;

  if p_new_owner_id is null or p_new_owner_id = v_uid then
    raise exception 'invalid: select another active member to receive trip ownership';
  end if;

  select * into v_trip
  from public.trips
  where id = p_trip_id
  for update;

  if not found then
    raise exception 'invalid: trip not found';
  end if;

  if v_trip.created_by <> v_uid then
    raise exception 'forbidden: only the current trip owner may transfer ownership';
  end if;

  if v_trip.status = 'archived' then
    raise exception 'archived: archived trips are read-only and cannot transfer ownership';
  end if;

  select * into v_current_owner
  from public.trip_members
  where trip_id = p_trip_id
    and user_id = v_uid
    and status = 'active'
  for update;

  if not found then
    raise exception 'invalid: current owner active membership record not found';
  end if;

  select * into v_target
  from public.trip_members
  where trip_id = p_trip_id
    and user_id = p_new_owner_id
    and status = 'active'
  for update;

  if not found then
    raise exception 'invalid: new owner must be an active member of this trip';
  end if;

  update public.trip_members
  set role = 'admin'
  where id = v_target.id;

  update public.trip_members
  set role = 'member'
  where id = v_current_owner.id;

  perform set_config('app.allow_owner_transfer', 'on', true);

  update public.trips
  set created_by = p_new_owner_id
  where id = p_trip_id;

  perform set_config('app.allow_owner_transfer', 'off', true);

  insert into public.activity_logs (trip_id, actor_id, action, entity_type, entity_id, metadata)
  values (
    p_trip_id,
    v_uid,
    'trip.ownership_transferred',
    'trip',
    p_trip_id,
    jsonb_build_object(
      'previous_owner_id', v_uid,
      'new_owner_id', p_new_owner_id
    )
  );
end;
$$;

revoke all on function public.transfer_trip_ownership(uuid, uuid) from public;
grant execute on function public.transfer_trip_ownership(uuid, uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 6. Least-privilege table grants across all 11 public tables
-- ----------------------------------------------------------------------------
-- Anon role has zero direct table privileges (invite preview uses RPC only).
revoke all on
  public.profiles,
  public.trips,
  public.trip_members,
  public.membership_periods,
  public.trip_invites,
  public.trip_stops,
  public.trip_legs,
  public.expenses,
  public.expense_splits,
  public.settlements,
  public.activity_logs
from anon;

-- RPC-only financial, membership, and audit tables deny direct INSERT/UPDATE/DELETE
-- from authenticated even before RLS evaluation.
revoke insert, update, delete on
  public.trip_members,
  public.membership_periods,
  public.trip_invites,
  public.expenses,
  public.expense_splits,
  public.settlements,
  public.activity_logs
from authenticated;
