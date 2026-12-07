-- ============================================================================
-- TripSplit Migration 0002: Row-Level Security, Auth Triggers & Secure RPCs
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Enable RLS on ALL user-accessible tables (default-deny)
-- ----------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.trips enable row level security;
alter table public.trip_members enable row level security;
alter table public.membership_periods enable row level security;
alter table public.trip_invites enable row level security;
alter table public.trip_stops enable row level security;
alter table public.trip_legs enable row level security;
alter table public.expenses enable row level security;
alter table public.expense_splits enable row level security;
alter table public.settlements enable row level security;
alter table public.activity_logs enable row level security;

-- ----------------------------------------------------------------------------
-- Hardened SECURITY DEFINER authorization & eligibility helpers
-- ----------------------------------------------------------------------------
create or replace function public.is_trip_member(p_trip_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.trip_members tm
    where tm.trip_id = p_trip_id
      and tm.user_id = auth.uid()
  );
$$;

create or replace function public.is_active_trip_member(p_trip_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.trip_members tm
    where tm.trip_id = p_trip_id
      and tm.user_id = auth.uid()
      and tm.status = 'active'
  );
$$;

create or replace function public.is_trip_admin(p_trip_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.trip_members tm
    where tm.trip_id = p_trip_id
      and tm.user_id = auth.uid()
      and tm.role = 'admin'
      and tm.status = 'active'
  );
$$;

create or replace function public.is_user_eligible_at(
  p_trip_id uuid,
  p_user_id uuid,
  p_at timestamptz
)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.membership_periods mp
    where mp.trip_id = p_trip_id
      and mp.user_id = p_user_id
      and mp.joined_at <= p_at
      and (mp.left_at is null or p_at <= mp.left_at)
  );
$$;

revoke all on function public.is_trip_member(uuid) from public;
revoke all on function public.is_active_trip_member(uuid) from public;
revoke all on function public.is_trip_admin(uuid) from public;
revoke all on function public.is_user_eligible_at(uuid, uuid, timestamptz) from public;

grant execute on function public.is_trip_member(uuid) to authenticated;
grant execute on function public.is_active_trip_member(uuid) to authenticated;
grant execute on function public.is_trip_admin(uuid) to authenticated;
grant execute on function public.is_user_eligible_at(uuid, uuid, timestamptz) to authenticated;

-- ----------------------------------------------------------------------------
-- Auth Profile Trigger (creates profile safely on signup without exposing secrets)
-- ----------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_name text;
  v_avatar text;
  v_phone text;
begin
  v_name := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
    nullif(trim(new.raw_user_meta_data ->> 'name'), ''),
    nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
    case
      when new.phone is not null then 'Traveler ' || right(new.phone, 4)
      else 'TripSplit Traveler'
    end
  );

  v_avatar := nullif(trim(coalesce(new.raw_user_meta_data ->> 'avatar_url', new.raw_user_meta_data ->> 'picture', '')), '');
  v_phone := case
    when new.phone is not null and new.phone ~ '^\+[1-9][0-9]{6,14}$' then new.phone
    else null
  end;

  insert into public.profiles (id, full_name, avatar_url, phone)
  values (new.id, left(v_name, 120), left(v_avatar, 2048), v_phone)
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ----------------------------------------------------------------------------
-- RLS Policies
-- ----------------------------------------------------------------------------

-- 1. profiles: self or co-member read; self insert/update only
create policy "profiles_select_self_or_comember"
  on public.profiles for select
  to authenticated
  using (
    auth.uid() = id
    or exists (
      select 1
      from public.trip_members tm_self
      join public.trip_members tm_other on tm_self.trip_id = tm_other.trip_id
      where tm_self.user_id = auth.uid()
        and tm_other.user_id = profiles.id
    )
  );

create policy "profiles_insert_own"
  on public.profiles for insert
  to authenticated
  with check (auth.uid() = id);

create policy "profiles_update_own"
  on public.profiles for update
  to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- 2. trips: members read; authenticated creator insert; trip admins update/delete
create policy "trips_select_member"
  on public.trips for select
  to authenticated
  using (
    public.is_trip_member(id)
    or created_by = auth.uid()
  );

create policy "trips_insert_creator"
  on public.trips for insert
  to authenticated
  with check (auth.uid() = created_by);

create policy "trips_update_admin"
  on public.trips for update
  to authenticated
  using (public.is_trip_admin(id))
  with check (public.is_trip_admin(id));

create policy "trips_delete_admin_owner"
  on public.trips for delete
  to authenticated
  using (public.is_trip_admin(id) and created_by = auth.uid());

-- 3. trip_members: members read only; mutations strictly through SECURITY DEFINER RPCs
create policy "trip_members_select_member"
  on public.trip_members for select
  to authenticated
  using (public.is_trip_member(trip_id));

-- 4. membership_periods: members read only; mutations strictly through SECURITY DEFINER RPCs
create policy "membership_periods_select_member"
  on public.membership_periods for select
  to authenticated
  using (public.is_trip_member(trip_id));

-- 5. trip_invites: ONLY trip admins can view invite metadata; mutations via RPCs only
create policy "trip_invites_select_admin"
  on public.trip_invites for select
  to authenticated
  using (public.is_trip_admin(trip_id));

-- 6. trip_stops: members read; active trip members collaborate
create policy "trip_stops_select_member"
  on public.trip_stops for select
  to authenticated
  using (public.is_trip_member(trip_id));

create policy "trip_stops_insert_active_member"
  on public.trip_stops for insert
  to authenticated
  with check (public.is_active_trip_member(trip_id));

create policy "trip_stops_update_active_member"
  on public.trip_stops for update
  to authenticated
  using (public.is_active_trip_member(trip_id))
  with check (public.is_active_trip_member(trip_id));

create policy "trip_stops_delete_active_member"
  on public.trip_stops for delete
  to authenticated
  using (public.is_active_trip_member(trip_id));

-- 7. trip_legs: members read; active trip members collaborate
create policy "trip_legs_select_member"
  on public.trip_legs for select
  to authenticated
  using (public.is_trip_member(trip_id));

create policy "trip_legs_insert_active_member"
  on public.trip_legs for insert
  to authenticated
  with check (public.is_active_trip_member(trip_id));

create policy "trip_legs_update_active_member"
  on public.trip_legs for update
  to authenticated
  using (public.is_active_trip_member(trip_id))
  with check (public.is_active_trip_member(trip_id));

create policy "trip_legs_delete_active_member"
  on public.trip_legs for delete
  to authenticated
  using (public.is_active_trip_member(trip_id));

-- 8. expenses: members read only; financial writes via atomic RPCs (Stage 08)
create policy "expenses_select_member"
  on public.expenses for select
  to authenticated
  using (public.is_trip_member(trip_id));

-- 9. expense_splits: members read only; immutable snapshot written atomically with expenses
create policy "expense_splits_select_member"
  on public.expense_splits for select
  to authenticated
  using (public.is_trip_member(trip_id));

-- 10. settlements: members read only; state transitions strictly via controlled RPCs (Stage 09)
create policy "settlements_select_member"
  on public.settlements for select
  to authenticated
  using (public.is_trip_member(trip_id));

-- 11. activity_logs: members read only; append-only via controlled RPCs
create policy "activity_logs_select_member"
  on public.activity_logs for select
  to authenticated
  using (public.is_trip_member(trip_id));

-- ----------------------------------------------------------------------------
-- Controlled Transactional RPCs (SECURITY DEFINER, explicit auth.uid() checks)
-- ----------------------------------------------------------------------------

-- Atomic trip creation: creates trip + admin member + initial open period + audit log
create or replace function public.create_trip_with_admin(
  p_name text,
  p_description text,
  p_origin_name text,
  p_destination_name text,
  p_start_date date,
  p_end_date date,
  p_base_currency text default 'INR'
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_trip_id uuid;
  v_member_id uuid;
  v_now timestamptz := timezone('utc', now());
begin
  if v_uid is null then
    raise exception 'unauthenticated: user must be signed in';
  end if;

  insert into public.trips (
    name, description, origin_name, destination_name,
    start_date, end_date, base_currency, created_by
  )
  values (
    trim(p_name), coalesce(p_description, ''), trim(p_origin_name), trim(p_destination_name),
    p_start_date, p_end_date, upper(coalesce(p_base_currency, 'INR')), v_uid
  )
  returning id into v_trip_id;

  insert into public.trip_members (trip_id, user_id, role, status, joined_at)
  values (v_trip_id, v_uid, 'admin', 'active', v_now)
  returning id into v_member_id;

  insert into public.membership_periods (trip_id, user_id, trip_member_id, joined_at, added_by)
  values (v_trip_id, v_uid, v_member_id, v_now, v_uid);

  insert into public.activity_logs (trip_id, actor_id, action, entity_type, entity_id, metadata)
  values (v_trip_id, v_uid, 'trip.created', 'trip', v_trip_id, jsonb_build_object('base_currency', upper(coalesce(p_base_currency, 'INR'))));

  return v_trip_id;
end;
$$;

-- Create cryptographic invite (token hashed server-side before passing p_token_hash)
create or replace function public.create_trip_invite(
  p_trip_id uuid,
  p_token_hash text,
  p_invite_email text default null,
  p_expires_at timestamptz default (timezone('utc', now()) + interval '7 days')
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_invite_id uuid;
begin
  if v_uid is null then
    raise exception 'unauthenticated';
  end if;

  if not public.is_trip_admin(p_trip_id) then
    raise exception 'forbidden: admin privileges required';
  end if;

  insert into public.trip_invites (
    trip_id, invited_by, invite_email, invite_token_hash, status, expires_at
  )
  values (
    p_trip_id,
    v_uid,
    nullif(lower(trim(coalesce(p_invite_email, ''))), ''),
    p_token_hash,
    'pending',
    p_expires_at
  )
  returning id into v_invite_id;

  insert into public.activity_logs (trip_id, actor_id, action, entity_type, entity_id)
  values (p_trip_id, v_uid, 'invite.created', 'trip_invite', v_invite_id);

  return v_invite_id;
end;
$$;

-- Single-use atomic invitation acceptance
create or replace function public.accept_trip_invite(p_token_hash text)
returns uuid
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_user_email text;
  v_email_confirmed timestamptz;
  v_invite public.trip_invites%rowtype;
  v_member_id uuid;
  v_now timestamptz := timezone('utc', now());
begin
  if v_uid is null then
    raise exception 'unauthenticated';
  end if;

  select email, email_confirmed_at
  into v_user_email, v_email_confirmed
  from auth.users
  where id = v_uid;

  select *
  into v_invite
  from public.trip_invites
  where invite_token_hash = p_token_hash
  for update;

  if not found then
    raise exception 'invalid invitation';
  end if;

  if v_invite.status <> 'pending' then
    raise exception 'invitation already used or revoked';
  end if;

  if v_invite.expires_at <= v_now then
    update public.trip_invites
    set status = 'expired'
    where id = v_invite.id;
    raise exception 'invitation expired';
  end if;

  if v_invite.invite_email is not null then
    if v_email_confirmed is null or lower(coalesce(v_user_email, '')) <> lower(v_invite.invite_email) then
      raise exception 'email mismatch: verified invited email required';
    end if;
  end if;

  -- Upsert trip_members and create a new open membership_period if user is not currently active
  select id into v_member_id
  from public.trip_members
  where trip_id = v_invite.trip_id and user_id = v_uid
  for update;

  if v_member_id is null then
    insert into public.trip_members (trip_id, user_id, role, status, joined_at)
    values (v_invite.trip_id, v_uid, 'member', 'active', v_now)
    returning id into v_member_id;

    insert into public.membership_periods (trip_id, user_id, trip_member_id, joined_at, added_by)
    values (v_invite.trip_id, v_uid, v_member_id, v_now, v_invite.invited_by);
  else
    update public.trip_members
    set status = 'active', left_at = null
    where id = v_member_id and status = 'left';

    if not exists (
      select 1 from public.membership_periods
      where trip_id = v_invite.trip_id and user_id = v_uid and left_at is null
    ) then
      insert into public.membership_periods (trip_id, user_id, trip_member_id, joined_at, added_by)
      values (v_invite.trip_id, v_uid, v_member_id, v_now, v_invite.invited_by);
    end if;
  end if;

  update public.trip_invites
  set status = 'accepted', accepted_by = v_uid, accepted_at = v_now
  where id = v_invite.id;

  insert into public.activity_logs (trip_id, actor_id, action, entity_type, entity_id)
  values (v_invite.trip_id, v_uid, 'member.joined', 'trip_member', v_member_id);

  return v_invite.trip_id;
end;
$$;

-- Revoke pending invite (admin only)
create or replace function public.revoke_trip_invite(p_invite_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_trip_id uuid;
begin
  if v_uid is null then
    raise exception 'unauthenticated';
  end if;

  select trip_id into v_trip_id from public.trip_invites where id = p_invite_id for update;
  if v_trip_id is null then
    raise exception 'invalid invitation';
  end if;

  if not public.is_trip_admin(v_trip_id) then
    raise exception 'forbidden: admin privileges required';
  end if;

  update public.trip_invites
  set status = 'revoked', revoked_by = v_uid, revoked_at = timezone('utc', now())
  where id = p_invite_id and status = 'pending';

  insert into public.activity_logs (trip_id, actor_id, action, entity_type, entity_id)
  values (v_trip_id, v_uid, 'invite.revoked', 'trip_invite', p_invite_id);
end;
$$;

-- Leave trip (preserves membership_periods history by setting left_at instead of deleting)
create or replace function public.leave_trip(
  p_trip_id uuid,
  p_target_user_id uuid default null,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_target uuid := coalesce(p_target_user_id, v_uid);
  v_now timestamptz := timezone('utc', now());
  v_target_role text;
  v_active_admins integer;
begin
  if v_uid is null then
    raise exception 'unauthenticated';
  end if;

  if v_target <> v_uid and not public.is_trip_admin(p_trip_id) then
    raise exception 'forbidden: only admins can remove other members';
  end if;

  select role into v_target_role
  from public.trip_members
  where trip_id = p_trip_id and user_id = v_target and status = 'active'
  for update;

  if v_target_role is null then
    raise exception 'invalid: active membership not found';
  end if;

  if v_target_role = 'admin' then
    select count(*) into v_active_admins
    from public.trip_members
    where trip_id = p_trip_id and role = 'admin' and status = 'active';
    if v_active_admins <= 1 then
      raise exception 'forbidden: assign another admin before leaving';
    end if;
  end if;

  update public.membership_periods
  set left_at = v_now, leave_reason = left(nullif(trim(coalesce(p_reason, '')), ''), 300)
  where trip_id = p_trip_id and user_id = v_target and left_at is null;

  update public.trip_members
  set status = 'left', left_at = v_now
  where trip_id = p_trip_id and user_id = v_target;

  insert into public.activity_logs (trip_id, actor_id, action, entity_type, entity_id, metadata)
  values (p_trip_id, v_uid, 'member.left', 'trip_member', v_target, jsonb_build_object('target_user_id', v_target));
end;
$$;

-- Rejoin trip (opens a brand-new membership_period; old period remains intact)
create or replace function public.rejoin_trip(
  p_trip_id uuid,
  p_target_user_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_target uuid := coalesce(p_target_user_id, v_uid);
  v_member_id uuid;
  v_now timestamptz := timezone('utc', now());
begin
  if v_uid is null then
    raise exception 'unauthenticated';
  end if;

  if not public.is_trip_admin(p_trip_id) then
    raise exception 'forbidden: only trip admins can reactivate a departed member';
  end if;

  select id into v_member_id
  from public.trip_members
  where trip_id = p_trip_id and user_id = v_target and status = 'left'
  for update;

  if v_member_id is null then
    raise exception 'invalid: departed member not found';
  end if;

  update public.trip_members
  set status = 'active', left_at = null
  where id = v_member_id;

  insert into public.membership_periods (trip_id, user_id, trip_member_id, joined_at, added_by)
  values (p_trip_id, v_target, v_member_id, v_now, v_uid);

  insert into public.activity_logs (trip_id, actor_id, action, entity_type, entity_id, metadata)
  values (p_trip_id, v_uid, 'member.rejoined', 'trip_member', v_member_id, jsonb_build_object('target_user_id', v_target));
end;
$$;

-- Admin-only role change (members cannot self-promote)
create or replace function public.set_member_role(
  p_trip_id uuid,
  p_target_user_id uuid,
  p_role text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_active_admins integer;
begin
  if v_uid is null then
    raise exception 'unauthenticated';
  end if;

  if p_role not in ('admin', 'member') then
    raise exception 'invalid role';
  end if;

  if not public.is_trip_admin(p_trip_id) then
    raise exception 'forbidden: admin privileges required';
  end if;

  if p_role = 'member' then
    select count(*) into v_active_admins
    from public.trip_members
    where trip_id = p_trip_id and role = 'admin' and status = 'active';
    if v_active_admins <= 1 and exists (
      select 1 from public.trip_members
      where trip_id = p_trip_id and user_id = p_target_user_id and role = 'admin' and status = 'active'
    ) then
      raise exception 'forbidden: cannot demote the last active trip admin';
    end if;
  end if;

  update public.trip_members
  set role = p_role
  where trip_id = p_trip_id and user_id = p_target_user_id and status = 'active';

  insert into public.activity_logs (trip_id, actor_id, action, entity_type, entity_id, metadata)
  values (
    p_trip_id,
    v_uid,
    'member.role_updated',
    'trip_member',
    p_target_user_id,
    jsonb_build_object('target_user_id', p_target_user_id, 'role', p_role)
  );
end;
$$;

revoke all on function public.create_trip_with_admin(text, text, text, text, date, date, text) from public;
revoke all on function public.create_trip_invite(uuid, text, text, timestamptz) from public;
revoke all on function public.accept_trip_invite(text) from public;
revoke all on function public.revoke_trip_invite(uuid) from public;
revoke all on function public.leave_trip(uuid, uuid, text) from public;
revoke all on function public.rejoin_trip(uuid, uuid) from public;
revoke all on function public.set_member_role(uuid, uuid, text) from public;

grant execute on function public.create_trip_with_admin(text, text, text, text, date, date, text) to authenticated;
grant execute on function public.create_trip_invite(uuid, text, text, timestamptz) to authenticated;
grant execute on function public.accept_trip_invite(text) to authenticated;
grant execute on function public.revoke_trip_invite(uuid) to authenticated;
grant execute on function public.leave_trip(uuid, uuid, text) to authenticated;
grant execute on function public.rejoin_trip(uuid, uuid) to authenticated;
grant execute on function public.set_member_role(uuid, uuid, text) to authenticated;
