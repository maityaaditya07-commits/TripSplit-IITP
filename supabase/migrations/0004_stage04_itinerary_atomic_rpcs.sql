-- ============================================================================
-- TripSplit Migration 0004: Multi-Stop Itinerary Atomicity, Legs & Concurrency
-- ============================================================================

-- 1. Optimistic concurrency version on trips for multi-user stop reordering
alter table public.trips
  add column if not exists itinerary_version integer not null default 1 check (itinerary_version >= 1);

-- 2. Expand transport modes & add optional leg departure/arrival timestamps
alter table public.trip_legs
  drop constraint if exists trip_legs_transport_mode_check;

alter table public.trip_legs
  add constraint trip_legs_transport_mode_check
  check (transport_mode in ('car', 'taxi', 'bus', 'train', 'flight', 'bike', 'walking', 'ferry', 'other'));

alter table public.trip_legs
  add column if not exists departure_at timestamptz,
  add column if not exists arrival_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'chk_trip_legs_dates'
  ) then
    alter table public.trip_legs
      add constraint chk_trip_legs_dates
      check (arrival_at is null or departure_at is null or arrival_at >= departure_at);
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 3. Atomic Stop Insertion (supports appending or inserting mid-route)
-- ----------------------------------------------------------------------------
create or replace function public.insert_trip_stop(
  p_trip_id uuid,
  p_name text,
  p_address text default null,
  p_latitude double precision default null,
  p_longitude double precision default null,
  p_arrival_at timestamptz default null,
  p_departure_at timestamptz default null,
  p_stay_duration_minutes integer default null,
  p_notes text default '',
  p_insert_after_stop_id uuid default null,
  p_insert_at_start boolean default false,
  p_expected_version integer default null
)
returns table (
  stop_id uuid,
  new_itinerary_version integer
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_trip public.trips%rowtype;
  v_insert_order integer;
  v_stop_count integer;
  v_new_stop_id uuid;
  v_prev_stop_id uuid;
  v_next_stop_id uuid;
  v_old_leg public.trip_legs%rowtype;
begin
  if v_uid is null then
    raise exception 'unauthenticated';
  end if;

  if not public.is_active_trip_member(p_trip_id) then
    raise exception 'forbidden: active trip membership required';
  end if;

  select * into v_trip
  from public.trips
  where id = p_trip_id
  for update;

  if not found then
    raise exception 'invalid: trip not found';
  end if;

  if v_trip.status = 'archived' then
    raise exception 'archived: archived trips cannot modify itinerary';
  end if;

  if p_expected_version is not null and v_trip.itinerary_version <> p_expected_version then
    raise exception 'conflict: itinerary was modified by another member';
  end if;

  select count(*) into v_stop_count
  from public.trip_stops
  where trip_id = p_trip_id;

  if p_insert_at_start then
    v_insert_order := 0;
  elsif p_insert_after_stop_id is not null then
    select sequence_order + 1 into v_insert_order
    from public.trip_stops
    where id = p_insert_after_stop_id and trip_id = p_trip_id;

    if v_insert_order is null then
      raise exception 'invalid: reference stop does not belong to this trip';
    end if;
  else
    v_insert_order := v_stop_count;
  end if;

  -- Shift stops at or after v_insert_order up by 1 (deferrable unique constraint handles safely)
  if v_insert_order < v_stop_count then
    update public.trip_stops
    set sequence_order = sequence_order + 1
    where trip_id = p_trip_id
      and sequence_order >= v_insert_order;
  end if;

  insert into public.trip_stops (
    trip_id, name, address, latitude, longitude, sequence_order,
    arrival_at, departure_at, stay_duration_minutes, notes, created_by
  )
  values (
    p_trip_id,
    trim(p_name),
    nullif(trim(coalesce(p_address, '')), ''),
    p_latitude,
    p_longitude,
    v_insert_order,
    p_arrival_at,
    p_departure_at,
    p_stay_duration_minutes,
    coalesce(p_notes, ''),
    v_uid
  )
  returning id into v_new_stop_id;

  -- Find neighboring stops in the updated sequence
  if v_insert_order > 0 then
    select id into v_prev_stop_id
    from public.trip_stops
    where trip_id = p_trip_id and sequence_order = v_insert_order - 1;
  end if;

  select id into v_next_stop_id
  from public.trip_stops
  where trip_id = p_trip_id and sequence_order = v_insert_order + 1;

  -- If inserted between prev and next, replace old direct leg (prev -> next) with (prev -> new) and (new -> next)
  if v_prev_stop_id is not null and v_next_stop_id is not null then
    select * into v_old_leg
    from public.trip_legs
    where trip_id = p_trip_id
      and from_stop_id = v_prev_stop_id
      and to_stop_id = v_next_stop_id;

    if found then
      delete from public.trip_legs where id = v_old_leg.id;
    end if;

    insert into public.trip_legs (trip_id, from_stop_id, to_stop_id, transport_mode)
    values (p_trip_id, v_prev_stop_id, v_new_stop_id, coalesce(v_old_leg.transport_mode, 'car'));

    insert into public.trip_legs (trip_id, from_stop_id, to_stop_id, transport_mode)
    values (p_trip_id, v_new_stop_id, v_next_stop_id, 'car');
  elsif v_prev_stop_id is not null then
    insert into public.trip_legs (trip_id, from_stop_id, to_stop_id, transport_mode)
    values (p_trip_id, v_prev_stop_id, v_new_stop_id, 'car');
  elsif v_next_stop_id is not null then
    insert into public.trip_legs (trip_id, from_stop_id, to_stop_id, transport_mode)
    values (p_trip_id, v_new_stop_id, v_next_stop_id, 'car');
  end if;

  update public.trips
  set itinerary_version = itinerary_version + 1
  where id = p_trip_id
  returning itinerary_version into new_itinerary_version;

  insert into public.activity_logs (trip_id, actor_id, action, entity_type, entity_id, metadata)
  values (
    p_trip_id,
    v_uid,
    'itinerary.stop_added',
    'trip_stop',
    v_new_stop_id,
    jsonb_build_object('stop_name', trim(p_name), 'sequence_order', v_insert_order)
  );

  stop_id := v_new_stop_id;
  return next;
end;
$$;

-- ----------------------------------------------------------------------------
-- 4. Update Stop Details
-- ----------------------------------------------------------------------------
create or replace function public.update_trip_stop(
  p_trip_id uuid,
  p_stop_id uuid,
  p_name text,
  p_address text default null,
  p_latitude double precision default null,
  p_longitude double precision default null,
  p_arrival_at timestamptz default null,
  p_departure_at timestamptz default null,
  p_stay_duration_minutes integer default null,
  p_notes text default ''
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_trip_status text;
  v_new_version integer;
begin
  if v_uid is null then
    raise exception 'unauthenticated';
  end if;

  if not public.is_active_trip_member(p_trip_id) then
    raise exception 'forbidden: active trip membership required';
  end if;

  select status into v_trip_status from public.trips where id = p_trip_id for update;
  if v_trip_status is null then
    raise exception 'invalid: trip not found';
  end if;
  if v_trip_status = 'archived' then
    raise exception 'archived: archived trips cannot modify itinerary';
  end if;

  update public.trip_stops
  set
    name = trim(p_name),
    address = nullif(trim(coalesce(p_address, '')), ''),
    latitude = p_latitude,
    longitude = p_longitude,
    arrival_at = p_arrival_at,
    departure_at = p_departure_at,
    stay_duration_minutes = p_stay_duration_minutes,
    notes = coalesce(p_notes, '')
  where id = p_stop_id and trip_id = p_trip_id;

  if not found then
    raise exception 'invalid: stop not found in this trip';
  end if;

  update public.trips
  set itinerary_version = itinerary_version + 1
  where id = p_trip_id
  returning itinerary_version into v_new_version;

  insert into public.activity_logs (trip_id, actor_id, action, entity_type, entity_id, metadata)
  values (
    p_trip_id,
    v_uid,
    'itinerary.stop_updated',
    'trip_stop',
    p_stop_id,
    jsonb_build_object('stop_name', trim(p_name))
  );

  return v_new_version;
end;
$$;

-- ----------------------------------------------------------------------------
-- 5. Atomic Delete Stop + Reconcile Sequence & Connecting Legs
-- ----------------------------------------------------------------------------
create or replace function public.delete_trip_stop_and_reconcile(
  p_trip_id uuid,
  p_stop_id uuid,
  p_expected_version integer default null
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_trip public.trips%rowtype;
  v_deleted_order integer;
  v_deleted_name text;
  v_prev_stop_id uuid;
  v_next_stop_id uuid;
  v_new_version integer;
begin
  if v_uid is null then
    raise exception 'unauthenticated';
  end if;

  if not public.is_active_trip_member(p_trip_id) then
    raise exception 'forbidden: active trip membership required';
  end if;

  select * into v_trip from public.trips where id = p_trip_id for update;
  if not found then
    raise exception 'invalid: trip not found';
  end if;

  if v_trip.status = 'archived' then
    raise exception 'archived: archived trips cannot modify itinerary';
  end if;

  if p_expected_version is not null and v_trip.itinerary_version <> p_expected_version then
    raise exception 'conflict: itinerary was modified by another member';
  end if;

  select sequence_order, name into v_deleted_order, v_deleted_name
  from public.trip_stops
  where id = p_stop_id and trip_id = p_trip_id
  for update;

  if v_deleted_order is null then
    raise exception 'invalid: stop not found in this trip';
  end if;

  if v_deleted_order > 0 then
    select id into v_prev_stop_id
    from public.trip_stops
    where trip_id = p_trip_id and sequence_order = v_deleted_order - 1;
  end if;

  select id into v_next_stop_id
  from public.trip_stops
  where trip_id = p_trip_id and sequence_order = v_deleted_order + 1;

  -- Cascade deletes legs referencing p_stop_id
  delete from public.trip_stops
  where id = p_stop_id and trip_id = p_trip_id;

  -- Compact sequence_order cleanly
  update public.trip_stops
  set sequence_order = sequence_order - 1
  where trip_id = p_trip_id and sequence_order > v_deleted_order;

  -- Bridge the newly adjacent stops if both existed
  if v_prev_stop_id is not null and v_next_stop_id is not null then
    insert into public.trip_legs (trip_id, from_stop_id, to_stop_id, transport_mode)
    values (p_trip_id, v_prev_stop_id, v_next_stop_id, 'car')
    on conflict (trip_id, from_stop_id, to_stop_id) do nothing;
  end if;

  update public.trips
  set itinerary_version = itinerary_version + 1
  where id = p_trip_id
  returning itinerary_version into v_new_version;

  insert into public.activity_logs (trip_id, actor_id, action, entity_type, entity_id, metadata)
  values (
    p_trip_id,
    v_uid,
    'itinerary.stop_deleted',
    'trip_stop',
    p_stop_id,
    jsonb_build_object('stop_name', v_deleted_name)
  );

  return v_new_version;
end;
$$;

-- ----------------------------------------------------------------------------
-- 6. Atomic Stop Reordering + Consecutive Leg Reconciliation
-- ----------------------------------------------------------------------------
create or replace function public.reorder_trip_stops_atomic(
  p_trip_id uuid,
  p_ordered_stop_ids uuid[],
  p_expected_version integer
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_trip public.trips%rowtype;
  v_existing_count integer;
  v_input_count integer;
  v_distinct_valid_count integer;
  v_idx integer;
  v_from_id uuid;
  v_to_id uuid;
  v_new_version integer;
begin
  if v_uid is null then
    raise exception 'unauthenticated';
  end if;

  if not public.is_active_trip_member(p_trip_id) then
    raise exception 'forbidden: active trip membership required';
  end if;

  select * into v_trip from public.trips where id = p_trip_id for update;
  if not found then
    raise exception 'invalid: trip not found';
  end if;

  if v_trip.status = 'archived' then
    raise exception 'archived: archived trips cannot modify itinerary';
  end if;

  if v_trip.itinerary_version <> p_expected_version then
    raise exception 'conflict: itinerary order was updated by another member';
  end if;

  select count(*) into v_existing_count
  from public.trip_stops
  where trip_id = p_trip_id;

  v_input_count := coalesce(array_length(p_ordered_stop_ids, 1), 0);

  if v_input_count <> v_existing_count then
    raise exception 'conflict: stop list count mismatch';
  end if;

  select count(distinct s.id) into v_distinct_valid_count
  from public.trip_stops s
  where s.trip_id = p_trip_id
    and s.id = any(p_ordered_stop_ids);

  if v_distinct_valid_count <> v_existing_count then
    raise exception 'invalid: stop list must exactly match stops belonging to this trip';
  end if;

  -- Update stop sequence orders atomically (deferrable unique constraint allows permutation in 1 tx)
  for v_idx in 1..v_input_count loop
    update public.trip_stops
    set sequence_order = v_idx - 1
    where id = p_ordered_stop_ids[v_idx]
      and trip_id = p_trip_id;
  end loop;

  -- Build desired consecutive stop pairs and delete any legs no longer consecutive
  create temporary table tmp_desired_pairs (
    from_stop_id uuid not null,
    to_stop_id uuid not null
  ) on commit drop;

  if v_input_count >= 2 then
    for v_idx in 1..(v_input_count - 1) loop
      v_from_id := p_ordered_stop_ids[v_idx];
      v_to_id := p_ordered_stop_ids[v_idx + 1];
      insert into tmp_desired_pairs (from_stop_id, to_stop_id) values (v_from_id, v_to_id);
    end loop;
  end if;

  delete from public.trip_legs l
  where l.trip_id = p_trip_id
    and not exists (
      select 1 from tmp_desired_pairs p
      where p.from_stop_id = l.from_stop_id
        and p.to_stop_id = l.to_stop_id
    );

  insert into public.trip_legs (trip_id, from_stop_id, to_stop_id, transport_mode)
  select p_trip_id, p.from_stop_id, p.to_stop_id, 'car'
  from tmp_desired_pairs p
  where not exists (
    select 1 from public.trip_legs l
    where l.trip_id = p_trip_id
      and l.from_stop_id = p.from_stop_id
      and l.to_stop_id = p.to_stop_id
  );

  update public.trips
  set itinerary_version = itinerary_version + 1
  where id = p_trip_id
  returning itinerary_version into v_new_version;

  insert into public.activity_logs (trip_id, actor_id, action, entity_type, entity_id, metadata)
  values (
    p_trip_id,
    v_uid,
    'itinerary.reordered',
    'trip',
    p_trip_id,
    jsonb_build_object('stop_count', v_input_count)
  );

  return v_new_version;
end;
$$;

-- ----------------------------------------------------------------------------
-- 7. Update Transport Leg Details
-- ----------------------------------------------------------------------------
create or replace function public.update_trip_leg(
  p_trip_id uuid,
  p_leg_id uuid,
  p_transport_mode text,
  p_departure_at timestamptz default null,
  p_arrival_at timestamptz default null,
  p_notes text default '',
  p_distance_meters integer default null,
  p_estimated_duration_minutes integer default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_trip_status text;
begin
  if v_uid is null then
    raise exception 'unauthenticated';
  end if;

  if not public.is_active_trip_member(p_trip_id) then
    raise exception 'forbidden: active trip membership required';
  end if;

  select status into v_trip_status from public.trips where id = p_trip_id;
  if v_trip_status is null then
    raise exception 'invalid: trip not found';
  end if;
  if v_trip_status = 'archived' then
    raise exception 'archived: archived trips cannot modify itinerary';
  end if;

  update public.trip_legs
  set
    transport_mode = p_transport_mode,
    departure_at = p_departure_at,
    arrival_at = p_arrival_at,
    notes = coalesce(p_notes, ''),
    distance_meters = p_distance_meters,
    estimated_duration_minutes = p_estimated_duration_minutes
  where id = p_leg_id and trip_id = p_trip_id;

  if not found then
    raise exception 'invalid: trip leg not found in this trip';
  end if;

  insert into public.activity_logs (trip_id, actor_id, action, entity_type, entity_id, metadata)
  values (
    p_trip_id,
    v_uid,
    'itinerary.leg_updated',
    'trip_leg',
    p_leg_id,
    jsonb_build_object('transport_mode', p_transport_mode)
  );
end;
$$;

revoke all on function public.insert_trip_stop(uuid, text, text, double precision, double precision, timestamptz, timestamptz, integer, text, uuid, boolean, integer) from public;
revoke all on function public.update_trip_stop(uuid, uuid, text, text, double precision, double precision, timestamptz, timestamptz, integer, text) from public;
revoke all on function public.delete_trip_stop_and_reconcile(uuid, uuid, integer) from public;
revoke all on function public.reorder_trip_stops_atomic(uuid, uuid[], integer) from public;
revoke all on function public.update_trip_leg(uuid, uuid, text, timestamptz, timestamptz, text, integer, integer) from public;

grant execute on function public.insert_trip_stop(uuid, text, text, double precision, double precision, timestamptz, timestamptz, integer, text, uuid, boolean, integer) to authenticated;
grant execute on function public.update_trip_stop(uuid, uuid, text, text, double precision, double precision, timestamptz, timestamptz, integer, text) to authenticated;
grant execute on function public.delete_trip_stop_and_reconcile(uuid, uuid, integer) to authenticated;
grant execute on function public.reorder_trip_stops_atomic(uuid, uuid[], integer) to authenticated;
grant execute on function public.update_trip_leg(uuid, uuid, text, timestamptz, timestamptz, text, integer, integer) to authenticated;
