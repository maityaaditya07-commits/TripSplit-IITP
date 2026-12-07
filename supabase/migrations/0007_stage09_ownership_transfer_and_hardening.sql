-- ============================================================================
-- TripSplit Migration 0007: Atomic Ownership Transfer & Trigger Hardening
-- ============================================================================

-- 1. Update owner-immutability trigger to block direct SQL/PostgREST reassignment
-- while permitting atomic reassignment ONLY inside transfer_trip_ownership().
create or replace function public.prevent_trip_owner_change()
returns trigger
language plpgsql
as $$
begin
  if new.created_by is distinct from old.created_by then
    if coalesce(current_setting('app.allow_owner_transfer', true), '') <> 'on' then
      raise exception 'Trip ownership cannot be reassigned directly.';
    end if;
  end if;
  return new;
end;
$$;

-- 2. Controlled Atomic Trip Ownership Transfer RPC
-- Guarantees:
-- - Only the current owner (`trips.created_by = auth.uid()`) can transfer ownership.
-- - Target user must be a distinct, currently active member of the same trip.
-- - Exactly one owner (`trips.created_by`) remains at all times.
-- - New owner is granted `admin` role; former owner steps down to `member` role
--   (leaving them free to remain a member or leave the trip cleanly).
-- - Transaction-local GUC prevents bypass outside this RPC; rolls back atomically on failure.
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
