-- ============================================================================
-- TripSplit Migration 0003: Trip Lifecycle, Owner Protection & Invite Previews
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Harden leave_trip: protect Trip Owner (trips.created_by) & log removal vs departure
-- ----------------------------------------------------------------------------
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
  v_owner_id uuid;
  v_target_role text;
  v_active_admins integer;
  v_action text;
begin
  if v_uid is null then
    raise exception 'unauthenticated';
  end if;

  select created_by into v_owner_id
  from public.trips
  where id = p_trip_id;

  if v_owner_id is null then
    raise exception 'invalid: trip not found';
  end if;

  if v_target = v_owner_id then
    raise exception 'forbidden: trip owner cannot leave or be removed without ownership transfer';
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

  v_action := case when v_target = v_uid then 'member.left' else 'member.removed' end;

  insert into public.activity_logs (trip_id, actor_id, action, entity_type, entity_id, metadata)
  values (
    p_trip_id,
    v_uid,
    v_action,
    'trip_member',
    v_target,
    jsonb_build_object('target_user_id', v_target)
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- 2. Harden set_member_role: protect Trip Owner from demotion
-- ----------------------------------------------------------------------------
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
  v_owner_id uuid;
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

  select created_by into v_owner_id from public.trips where id = p_trip_id;
  if v_owner_id is null then
    raise exception 'invalid: trip not found';
  end if;

  if p_target_user_id = v_owner_id and p_role <> 'admin' then
    raise exception 'forbidden: trip owner role cannot be demoted';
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

  if not found then
    raise exception 'invalid: active member not found';
  end if;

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

-- ----------------------------------------------------------------------------
-- 3. Harden accept_trip_invite: reject duplicate active membership before burning token
-- ----------------------------------------------------------------------------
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
  v_member_status text;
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

  select id, status into v_member_id, v_member_status
  from public.trip_members
  where trip_id = v_invite.trip_id and user_id = v_uid
  for update;

  if v_member_id is not null and v_member_status = 'active' then
    raise exception 'duplicate membership: already an active member of this trip';
  end if;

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
  values (v_invite.trip_id, v_uid, 'invite.accepted', 'trip_invite', v_invite.id);

  insert into public.activity_logs (trip_id, actor_id, action, entity_type, entity_id)
  values (v_invite.trip_id, v_uid, 'member.joined', 'trip_member', v_member_id);

  return v_invite.trip_id;
end;
$$;

-- ----------------------------------------------------------------------------
-- 4. Safe Trip Details Update & Financial Currency Lock RPC
-- ----------------------------------------------------------------------------
create or replace function public.update_trip_details(
  p_trip_id uuid,
  p_name text,
  p_description text,
  p_origin_name text,
  p_destination_name text,
  p_start_date date,
  p_end_date date,
  p_base_currency text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_trip public.trips%rowtype;
  v_normalized_currency text := upper(trim(coalesce(p_base_currency, 'INR')));
  v_has_financial_records boolean;
begin
  if v_uid is null then
    raise exception 'unauthenticated';
  end if;

  if not public.is_trip_admin(p_trip_id) then
    raise exception 'forbidden: admin privileges required';
  end if;

  select * into v_trip from public.trips where id = p_trip_id for update;
  if not found then
    raise exception 'invalid: trip not found';
  end if;

  if v_trip.status = 'archived' then
    raise exception 'invalid lifecycle: archived trips cannot be edited';
  end if;

  if p_end_date < p_start_date then
    raise exception 'invalid dates: end date cannot precede start date';
  end if;

  if v_normalized_currency <> v_trip.base_currency then
    select (
      exists (select 1 from public.expenses where trip_id = p_trip_id and status = 'active')
      or exists (select 1 from public.settlements where trip_id = p_trip_id and status <> 'cancelled')
    ) into v_has_financial_records;

    if v_has_financial_records then
      raise exception 'currency locked: cannot change base currency after expenses or settlements exist';
    end if;
  end if;

  update public.trips
  set
    name = trim(p_name),
    description = coalesce(p_description, ''),
    origin_name = trim(p_origin_name),
    destination_name = trim(p_destination_name),
    start_date = p_start_date,
    end_date = p_end_date,
    base_currency = v_normalized_currency
  where id = p_trip_id;

  insert into public.activity_logs (trip_id, actor_id, action, entity_type, entity_id, metadata)
  values (
    p_trip_id,
    v_uid,
    'trip.updated',
    'trip',
    p_trip_id,
    jsonb_build_object('base_currency', v_normalized_currency)
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- 5. Controlled Trip Lifecycle State Machine RPC
-- ----------------------------------------------------------------------------
create or replace function public.transition_trip_status(
  p_trip_id uuid,
  p_next_status text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_current_status text;
  v_now timestamptz := timezone('utc', now());
  v_action text;
begin
  if v_uid is null then
    raise exception 'unauthenticated';
  end if;

  if p_next_status not in ('upcoming', 'active', 'completed', 'archived') then
    raise exception 'invalid lifecycle: unknown status';
  end if;

  if not public.is_trip_admin(p_trip_id) then
    raise exception 'forbidden: admin privileges required';
  end if;

  select status into v_current_status from public.trips where id = p_trip_id for update;
  if not found then
    raise exception 'invalid: trip not found';
  end if;

  if v_current_status = p_next_status then
    return;
  end if;

  -- Valid transitions:
  -- upcoming -> active | completed | archived
  -- active -> completed | archived
  -- completed -> archived
  -- archived -> (terminal)
  if not (
    (v_current_status = 'upcoming' and p_next_status in ('active', 'completed', 'archived'))
    or (v_current_status = 'active' and p_next_status in ('completed', 'archived'))
    or (v_current_status = 'completed' and p_next_status = 'archived')
  ) then
    raise exception 'invalid lifecycle: transition from % to % is not permitted', v_current_status, p_next_status;
  end if;

  update public.trips
  set
    status = p_next_status,
    closed_at = case
      when p_next_status in ('completed', 'archived') and closed_at is null then v_now
      else closed_at
    end
  where id = p_trip_id;

  v_action := case p_next_status
    when 'active' then 'trip.activated'
    when 'completed' then 'trip.completed'
    when 'archived' then 'trip.archived'
    else 'trip.updated'
  end;

  insert into public.activity_logs (trip_id, actor_id, action, entity_type, entity_id, metadata)
  values (
    p_trip_id,
    v_uid,
    v_action,
    'trip',
    p_trip_id,
    jsonb_build_object('from', v_current_status, 'to', p_next_status)
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- 6. Safe Invite Preview & Email-Targeted Pending Invite RPCs (zero private leak)
-- ----------------------------------------------------------------------------
create or replace function public.get_trip_invite_preview(p_token_hash text)
returns table (
  invite_status text,
  trip_id uuid,
  trip_name text,
  origin_name text,
  destination_name text,
  start_date date,
  end_date date,
  expires_at timestamptz,
  requires_email_match boolean
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_invite public.trip_invites%rowtype;
  v_trip public.trips%rowtype;
  v_effective_status text;
begin
  select * into v_invite
  from public.trip_invites
  where invite_token_hash = p_token_hash;

  if not found then
    return query select 'invalid'::text, null::uuid, null::text, null::text, null::text, null::date, null::date, null::timestamptz, false;
    return;
  end if;

  select * into v_trip from public.trips where id = v_invite.trip_id;

  v_effective_status := case
    when v_invite.status = 'pending' and v_invite.expires_at <= timezone('utc', now()) then 'expired'
    else v_invite.status
  end;

  return query select
    v_effective_status,
    v_trip.id,
    v_trip.name,
    v_trip.origin_name,
    v_trip.destination_name,
    v_trip.start_date,
    v_trip.end_date,
    v_invite.expires_at,
    (v_invite.invite_email is not null);
end;
$$;

create or replace function public.get_my_pending_invites()
returns table (
  invite_id uuid,
  trip_id uuid,
  trip_name text,
  origin_name text,
  destination_name text,
  start_date date,
  end_date date,
  expires_at timestamptz,
  invited_by_name text
)
language plpgsql
stable
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_confirmed timestamptz;
begin
  if v_uid is null then
    return;
  end if;

  select email, email_confirmed_at into v_email, v_confirmed
  from auth.users where id = v_uid;

  if v_confirmed is null or v_email is null then
    return;
  end if;

  return query
  select
    ti.id,
    t.id,
    t.name,
    t.origin_name,
    t.destination_name,
    t.start_date,
    t.end_date,
    ti.expires_at,
    coalesce(nullif(p.full_name, ''), 'Trip Admin')
  from public.trip_invites ti
  join public.trips t on t.id = ti.trip_id
  left join public.profiles p on p.id = ti.invited_by
  where ti.status = 'pending'
    and ti.expires_at > timezone('utc', now())
    and ti.invite_email is not null
    and lower(ti.invite_email) = lower(v_email)
  order by ti.created_at desc;
end;
$$;

create or replace function public.accept_email_invite(p_invite_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_confirmed timestamptz;
  v_invite public.trip_invites%rowtype;
  v_member_id uuid;
  v_member_status text;
  v_now timestamptz := timezone('utc', now());
begin
  if v_uid is null then
    raise exception 'unauthenticated';
  end if;

  select email, email_confirmed_at into v_email, v_confirmed
  from auth.users where id = v_uid;

  select * into v_invite
  from public.trip_invites
  where id = p_invite_id
  for update;

  if not found then
    raise exception 'invalid invitation';
  end if;

  if v_invite.status <> 'pending' then
    raise exception 'invitation already used or revoked';
  end if;

  if v_invite.expires_at <= v_now then
    update public.trip_invites set status = 'expired' where id = v_invite.id;
    raise exception 'invitation expired';
  end if;

  if v_invite.invite_email is null or v_confirmed is null or lower(coalesce(v_email, '')) <> lower(v_invite.invite_email) then
    raise exception 'email mismatch: verified invited email required';
  end if;

  select id, status into v_member_id, v_member_status
  from public.trip_members
  where trip_id = v_invite.trip_id and user_id = v_uid
  for update;

  if v_member_id is not null and v_member_status = 'active' then
    raise exception 'duplicate membership: already an active member of this trip';
  end if;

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
  values (v_invite.trip_id, v_uid, 'invite.accepted', 'trip_invite', v_invite.id);

  insert into public.activity_logs (trip_id, actor_id, action, entity_type, entity_id)
  values (v_invite.trip_id, v_uid, 'member.joined', 'trip_member', v_member_id);

  return v_invite.trip_id;
end;
$$;

revoke all on function public.update_trip_details(uuid, text, text, text, text, date, date, text) from public;
revoke all on function public.transition_trip_status(uuid, text) from public;
revoke all on function public.get_trip_invite_preview(text) from public;
revoke all on function public.get_my_pending_invites() from public;
revoke all on function public.accept_email_invite(uuid) from public;

grant execute on function public.update_trip_details(uuid, text, text, text, text, date, date, text) to authenticated;
grant execute on function public.transition_trip_status(uuid, text) to authenticated;
grant execute on function public.get_trip_invite_preview(text) to anon, authenticated;
grant execute on function public.get_my_pending_invites() to authenticated;
grant execute on function public.accept_email_invite(uuid) to authenticated;
