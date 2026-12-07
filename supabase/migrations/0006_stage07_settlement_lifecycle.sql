-- ============================================================================
-- TripSplit Migration 0006: Auditable Settlement Lifecycle & Atomic RPCs
-- ============================================================================

-- 1. Preserve historical rows while extending status check to include 'disputed'
alter table public.settlements
  drop constraint if exists settlements_status_check;

alter table public.settlements
  add constraint settlements_status_check
  check (status in ('recorded', 'confirmed', 'disputed', 'cancelled'));

-- 2. Add audit, dispute, optimistic locking, and idempotency columns safely
alter table public.settlements
  add column if not exists confirmed_at timestamptz,
  add column if not exists disputed_by uuid references public.profiles(id) on delete set null,
  add column if not exists disputed_at timestamptz,
  add column if not exists dispute_reason text check (
    dispute_reason is null or char_length(dispute_reason) <= 500
  ),
  add column if not exists cancelled_at timestamptz,
  add column if not exists version integer not null default 1 check (version >= 1),
  add column if not exists idempotency_key text check (
    idempotency_key is null or char_length(trim(idempotency_key)) between 8 and 128
  );

create unique index if not exists uq_settlements_trip_idempotency
  on public.settlements (trip_id, idempotency_key)
  where idempotency_key is not null;

-- ----------------------------------------------------------------------------
-- 3. Record Settlement RPC (initial state strictly 'recorded', never 'confirmed')
-- ----------------------------------------------------------------------------
create or replace function public.record_settlement(
  p_trip_id uuid,
  p_to_user_id uuid,
  p_amount_minor bigint,
  p_currency text default 'INR',
  p_notes text default '',
  p_settled_at timestamptz default null,
  p_idempotency_key text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_trip public.trips%rowtype;
  v_clean_key text := nullif(trim(coalesce(p_idempotency_key, '')), '');
  v_existing_id uuid;
  v_settlement_id uuid;
  v_now timestamptz := timezone('utc', now());
begin
  if v_uid is null then
    raise exception 'unauthenticated';
  end if;

  -- Lock trip row to prevent concurrent archival/currency mutation during write
  select * into v_trip from public.trips where id = p_trip_id for update;
  if not found then
    raise exception 'invalid: trip not found';
  end if;

  if v_trip.status = 'archived' then
    raise exception 'archived: archived trips cannot record settlements';
  end if;

  -- Payer (authenticated user) and receiver must both be members of THIS trip
  if not public.is_trip_member(p_trip_id) then
    raise exception 'forbidden: trip membership required to record a settlement';
  end if;

  if p_to_user_id is null or p_to_user_id = v_uid then
    raise exception 'invalid: payer and receiver must be different trip members';
  end if;

  if not exists (
    select 1 from public.trip_members tm
    where tm.trip_id = p_trip_id and tm.user_id = p_to_user_id
  ) then
    raise exception 'invalid: receiver must be a member of this trip';
  end if;

  if p_amount_minor is null or p_amount_minor <= 0 then
    raise exception 'invalid: settlement amount_minor must be positive';
  end if;

  if upper(trim(coalesce(p_currency, ''))) <> v_trip.base_currency then
    raise exception 'invalid: settlement currency must match trip base currency (%)', v_trip.base_currency;
  end if;

  if v_clean_key is not null then
    if char_length(v_clean_key) < 8 or char_length(v_clean_key) > 128 then
      raise exception 'invalid: idempotency key length must be between 8 and 128 characters';
    end if;

    select id into v_existing_id
    from public.settlements
    where trip_id = p_trip_id
      and idempotency_key = v_clean_key
      and recorded_by = v_uid;

    if v_existing_id is not null then
      return v_existing_id;
    end if;
  end if;

  insert into public.settlements (
    trip_id,
    from_user_id,
    to_user_id,
    amount_minor,
    currency,
    status,
    recorded_by,
    settled_at,
    notes,
    idempotency_key
  )
  values (
    p_trip_id,
    v_uid,
    p_to_user_id,
    p_amount_minor,
    v_trip.base_currency,
    'recorded',
    v_uid,
    coalesce(p_settled_at, v_now),
    coalesce(left(trim(p_notes), 500), ''),
    v_clean_key
  )
  returning id into v_settlement_id;

  insert into public.activity_logs (trip_id, actor_id, action, entity_type, entity_id, metadata)
  values (
    p_trip_id,
    v_uid,
    'settlement.recorded',
    'settlement',
    v_settlement_id,
    jsonb_build_object(
      'currency', v_trip.base_currency,
      'status', 'recorded',
      'to_user_id', p_to_user_id
    )
  );

  return v_settlement_id;
end;
$$;

-- ----------------------------------------------------------------------------
-- 4. Receiver Confirm Settlement RPC (atomic row-lock transition recorded -> confirmed)
-- ----------------------------------------------------------------------------
create or replace function public.confirm_settlement(
  p_trip_id uuid,
  p_settlement_id uuid,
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
  v_row public.settlements%rowtype;
  v_new_version integer;
  v_now timestamptz := timezone('utc', now());
begin
  if v_uid is null then
    raise exception 'unauthenticated';
  end if;

  select * into v_trip from public.trips where id = p_trip_id;
  if not found then
    raise exception 'invalid: trip not found';
  end if;

  if v_trip.status = 'archived' then
    raise exception 'archived: archived trips cannot modify settlements';
  end if;

  if not public.is_trip_member(p_trip_id) then
    raise exception 'forbidden: trip membership required';
  end if;

  select * into v_row
  from public.settlements
  where id = p_settlement_id
    and trip_id = p_trip_id
  for update;

  if not found then
    raise exception 'invalid: settlement not found in this trip';
  end if;

  if v_row.to_user_id <> v_uid then
    raise exception 'forbidden: only the intended receiver may confirm settlement receipt';
  end if;

  if p_expected_version is not null and v_row.version <> p_expected_version then
    raise exception 'conflict: settlement was modified concurrently; refresh and try again';
  end if;

  if v_row.status <> 'recorded' then
    raise exception 'conflict: only recorded settlements can be confirmed (current status: %)', v_row.status;
  end if;

  update public.settlements
  set
    status = 'confirmed',
    confirmed_by = v_uid,
    confirmed_at = v_now,
    settled_at = coalesce(settled_at, v_now),
    version = version + 1
  where id = p_settlement_id
    and trip_id = p_trip_id
  returning version into v_new_version;

  insert into public.activity_logs (trip_id, actor_id, action, entity_type, entity_id, metadata)
  values (
    p_trip_id,
    v_uid,
    'settlement.confirmed',
    'settlement',
    p_settlement_id,
    jsonb_build_object(
      'from_user_id', v_row.from_user_id,
      'previous_status', v_row.status,
      'new_status', 'confirmed',
      'version', v_new_version
    )
  );

  return v_new_version;
end;
$$;

-- ----------------------------------------------------------------------------
-- 5. Receiver Dispute Settlement RPC (atomic row-lock transition recorded -> disputed)
-- ----------------------------------------------------------------------------
create or replace function public.dispute_settlement(
  p_trip_id uuid,
  p_settlement_id uuid,
  p_reason text,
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
  v_row public.settlements%rowtype;
  v_clean_reason text := trim(coalesce(p_reason, ''));
  v_new_version integer;
  v_now timestamptz := timezone('utc', now());
begin
  if v_uid is null then
    raise exception 'unauthenticated';
  end if;

  if char_length(v_clean_reason) < 3 or char_length(v_clean_reason) > 500 then
    raise exception 'invalid: dispute reason must be between 3 and 500 characters';
  end if;

  select * into v_trip from public.trips where id = p_trip_id;
  if not found then
    raise exception 'invalid: trip not found';
  end if;

  if v_trip.status = 'archived' then
    raise exception 'archived: archived trips cannot modify settlements';
  end if;

  if not public.is_trip_member(p_trip_id) then
    raise exception 'forbidden: trip membership required';
  end if;

  select * into v_row
  from public.settlements
  where id = p_settlement_id
    and trip_id = p_trip_id
  for update;

  if not found then
    raise exception 'invalid: settlement not found in this trip';
  end if;

  if v_row.to_user_id <> v_uid then
    raise exception 'forbidden: only the intended receiver may dispute this settlement';
  end if;

  if p_expected_version is not null and v_row.version <> p_expected_version then
    raise exception 'conflict: settlement was modified concurrently; refresh and try again';
  end if;

  if v_row.status <> 'recorded' then
    raise exception 'conflict: only recorded settlements can be disputed (current status: %)', v_row.status;
  end if;

  update public.settlements
  set
    status = 'disputed',
    disputed_by = v_uid,
    disputed_at = v_now,
    dispute_reason = v_clean_reason,
    version = version + 1
  where id = p_settlement_id
    and trip_id = p_trip_id
  returning version into v_new_version;

  insert into public.activity_logs (trip_id, actor_id, action, entity_type, entity_id, metadata)
  values (
    p_trip_id,
    v_uid,
    'settlement.disputed',
    'settlement',
    p_settlement_id,
    jsonb_build_object(
      'from_user_id', v_row.from_user_id,
      'previous_status', v_row.status,
      'new_status', 'disputed',
      'reason_length', char_length(v_clean_reason),
      'version', v_new_version
    )
  );

  return v_new_version;
end;
$$;

-- ----------------------------------------------------------------------------
-- 6. Payer Cancel Settlement RPC (atomic row-lock transition recorded -> cancelled)
-- ----------------------------------------------------------------------------
create or replace function public.cancel_settlement(
  p_trip_id uuid,
  p_settlement_id uuid,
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
  v_row public.settlements%rowtype;
  v_new_version integer;
  v_now timestamptz := timezone('utc', now());
begin
  if v_uid is null then
    raise exception 'unauthenticated';
  end if;

  select * into v_trip from public.trips where id = p_trip_id;
  if not found then
    raise exception 'invalid: trip not found';
  end if;

  if v_trip.status = 'archived' then
    raise exception 'archived: archived trips cannot cancel settlements';
  end if;

  if not public.is_trip_member(p_trip_id) then
    raise exception 'forbidden: trip membership required';
  end if;

  select * into v_row
  from public.settlements
  where id = p_settlement_id
    and trip_id = p_trip_id
  for update;

  if not found then
    raise exception 'invalid: settlement not found in this trip';
  end if;

  if v_row.from_user_id <> v_uid and v_row.recorded_by <> v_uid then
    raise exception 'forbidden: only the settlement payer or creator may cancel it';
  end if;

  if p_expected_version is not null and v_row.version <> p_expected_version then
    raise exception 'conflict: settlement was modified concurrently; refresh and try again';
  end if;

  if v_row.status <> 'recorded' then
    raise exception 'conflict: only unconfirmed recorded settlements can be cancelled (current status: %)', v_row.status;
  end if;

  update public.settlements
  set
    status = 'cancelled',
    cancelled_by = v_uid,
    cancelled_at = v_now,
    version = version + 1
  where id = p_settlement_id
    and trip_id = p_trip_id
  returning version into v_new_version;

  insert into public.activity_logs (trip_id, actor_id, action, entity_type, entity_id, metadata)
  values (
    p_trip_id,
    v_uid,
    'settlement.cancelled',
    'settlement',
    p_settlement_id,
    jsonb_build_object(
      'to_user_id', v_row.to_user_id,
      'previous_status', v_row.status,
      'new_status', 'cancelled',
      'version', v_new_version
    )
  );

  return v_new_version;
end;
$$;

-- Explicit least-privilege grants
revoke all on function public.record_settlement(uuid, uuid, bigint, text, text, timestamptz, text) from public;
revoke all on function public.confirm_settlement(uuid, uuid, integer) from public;
revoke all on function public.dispute_settlement(uuid, uuid, text, integer) from public;
revoke all on function public.cancel_settlement(uuid, uuid, integer) from public;

grant execute on function public.record_settlement(uuid, uuid, bigint, text, text, timestamptz, text) to authenticated;
grant execute on function public.confirm_settlement(uuid, uuid, integer) to authenticated;
grant execute on function public.dispute_settlement(uuid, uuid, text, integer) to authenticated;
grant execute on function public.cancel_settlement(uuid, uuid, integer) to authenticated;
