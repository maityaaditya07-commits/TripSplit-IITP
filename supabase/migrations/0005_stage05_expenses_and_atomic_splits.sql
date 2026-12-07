-- ============================================================================
-- TripSplit Migration 0005: Expense Categories, Versioning & Atomic Split RPCs
-- ============================================================================

-- 1. Align expense categories with Master Specification while preserving legacy values
alter table public.expenses
  drop constraint if exists expenses_category_check;

alter table public.expenses
  add constraint expenses_category_check
  check (
    category in (
      'accommodation',
      'stay',
      'transport',
      'food',
      'activities',
      'shopping',
      'fuel',
      'miscellaneous',
      'other'
    )
  );

-- 2. Add optional notes and optimistic concurrency version on expenses
alter table public.expenses
  add column if not exists notes text not null default '' check (char_length(notes) <= 1000),
  add column if not exists version integer not null default 1 check (version >= 1);

-- ----------------------------------------------------------------------------
-- 3. Atomic Expense + Splits Creation RPC
-- ----------------------------------------------------------------------------
create or replace function public.create_expense_with_splits(
  p_trip_id uuid,
  p_title text,
  p_description text default '',
  p_category text default 'miscellaneous',
  p_amount_minor bigint default 0,
  p_currency text default 'INR',
  p_paid_by uuid default null,
  p_expense_date timestamptz default timezone('utc', now()),
  p_split_type text default 'equal',
  p_is_fixed_cost boolean default false,
  p_notes text default '',
  p_override_reason text default null,
  p_splits jsonb default '[]'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_trip public.trips%rowtype;
  v_is_admin boolean;
  v_expense_id uuid;
  v_split_count integer;
  v_distinct_users integer;
  v_split_sum bigint;
  v_has_override boolean;
  v_ineligible_count integer;
  v_bad_member_count integer;
begin
  if v_uid is null then
    raise exception 'unauthenticated';
  end if;

  if not public.is_active_trip_member(p_trip_id) then
    raise exception 'forbidden: active trip membership required';
  end if;

  v_is_admin := public.is_trip_admin(p_trip_id);

  select * into v_trip from public.trips where id = p_trip_id for update;
  if not found then
    raise exception 'invalid: trip not found';
  end if;

  if v_trip.status = 'archived' then
    raise exception 'archived: archived trips cannot record expenses';
  end if;

  if upper(trim(coalesce(p_currency, ''))) <> v_trip.base_currency then
    raise exception 'invalid: expense currency must match trip base currency (%)', v_trip.base_currency;
  end if;

  if p_amount_minor is null or p_amount_minor <= 0 then
    raise exception 'invalid: amount_minor must be positive';
  end if;

  if p_paid_by is null or not exists (
    select 1 from public.trip_members tm
    where tm.trip_id = p_trip_id and tm.user_id = p_paid_by
  ) then
    raise exception 'invalid: payer must be a member of this trip';
  end if;

  if jsonb_typeof(p_splits) <> 'array' or jsonb_array_length(p_splits) = 0 then
    raise exception 'invalid: at least one participant split is required';
  end if;

  select
    count(*),
    count(distinct (elem ->> 'user_id')::uuid),
    coalesce(sum((elem ->> 'share_minor')::bigint), 0),
    bool_or(coalesce((elem ->> 'is_admin_override')::boolean, false))
  into v_split_count, v_distinct_users, v_split_sum, v_has_override
  from jsonb_array_elements(p_splits) as elem;

  if v_split_count <> v_distinct_users then
    raise exception 'invalid: duplicate participants in split';
  end if;

  if v_split_sum <> p_amount_minor then
    raise exception 'invalid: split shares sum (%) does not match expense amount (%)', v_split_sum, p_amount_minor;
  end if;

  if exists (
    select 1 from jsonb_array_elements(p_splits) as elem
    where (elem ->> 'share_minor')::bigint < 0
  ) then
    raise exception 'invalid: negative split share is not permitted';
  end if;

  -- Every split participant must belong to trip_members of THIS trip (prevent cross-trip injection)
  select count(*) into v_bad_member_count
  from jsonb_array_elements(p_splits) as elem
  where not exists (
    select 1 from public.trip_members tm
    where tm.trip_id = p_trip_id
      and tm.user_id = (elem ->> 'user_id')::uuid
  );

  if v_bad_member_count > 0 then
    raise exception 'invalid: all participants must belong to this trip';
  end if;

  if v_has_override then
    if not v_is_admin then
      raise exception 'forbidden: only trip admins may override membership eligibility';
    end if;
    if nullif(trim(coalesce(p_override_reason, '')), '') is null then
      raise exception 'invalid: administrative eligibility override requires a documented reason';
    end if;
  end if;

  -- Enforce membership-period eligibility for all non-overridden participants
  select count(*) into v_ineligible_count
  from jsonb_array_elements(p_splits) as elem
  where coalesce((elem ->> 'is_admin_override')::boolean, false) = false
    and not public.is_user_eligible_at(p_trip_id, (elem ->> 'user_id')::uuid, p_expense_date);

  if v_ineligible_count > 0 then
    raise exception 'eligibility: one or more participants were not active members at the expense timestamp';
  end if;

  insert into public.expenses (
    trip_id, title, description, category, amount_minor, currency,
    paid_by, expense_date, split_type, is_fixed_cost, notes,
    eligibility_override_reason, created_by
  )
  values (
    p_trip_id,
    trim(p_title),
    coalesce(p_description, ''),
    p_category,
    p_amount_minor,
    v_trip.base_currency,
    p_paid_by,
    p_expense_date,
    p_split_type,
    coalesce(p_is_fixed_cost, false),
    coalesce(p_notes, ''),
    case when v_has_override then trim(p_override_reason) else null end,
    v_uid
  )
  returning id into v_expense_id;

  insert into public.expense_splits (expense_id, trip_id, user_id, share_minor, is_admin_override)
  select
    v_expense_id,
    p_trip_id,
    (elem ->> 'user_id')::uuid,
    (elem ->> 'share_minor')::bigint,
    coalesce((elem ->> 'is_admin_override')::boolean, false)
  from jsonb_array_elements(p_splits) as elem;

  insert into public.activity_logs (trip_id, actor_id, action, entity_type, entity_id, metadata)
  values (
    p_trip_id,
    v_uid,
    'expense.created',
    'expense',
    v_expense_id,
    jsonb_build_object(
      'title', left(trim(p_title), 80),
      'category', p_category,
      'split_type', p_split_type,
      'participant_count', v_split_count,
      'has_override', v_has_override
    )
  );

  return v_expense_id;
end;
$$;

-- ----------------------------------------------------------------------------
-- 4. Atomic Expense + Splits Update RPC (with optimistic concurrency check)
-- ----------------------------------------------------------------------------
create or replace function public.update_expense_with_splits(
  p_trip_id uuid,
  p_expense_id uuid,
  p_expected_version integer,
  p_title text,
  p_description text default '',
  p_category text default 'miscellaneous',
  p_amount_minor bigint default 0,
  p_paid_by uuid default null,
  p_expense_date timestamptz default timezone('utc', now()),
  p_split_type text default 'equal',
  p_is_fixed_cost boolean default false,
  p_notes text default '',
  p_override_reason text default null,
  p_splits jsonb default '[]'::jsonb
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_trip public.trips%rowtype;
  v_expense public.expenses%rowtype;
  v_is_admin boolean;
  v_split_count integer;
  v_distinct_users integer;
  v_split_sum bigint;
  v_has_override boolean;
  v_ineligible_count integer;
  v_bad_member_count integer;
  v_new_version integer;
begin
  if v_uid is null then
    raise exception 'unauthenticated';
  end if;

  if not public.is_active_trip_member(p_trip_id) then
    raise exception 'forbidden: active trip membership required';
  end if;

  v_is_admin := public.is_trip_admin(p_trip_id);

  select * into v_trip from public.trips where id = p_trip_id for update;
  if not found then
    raise exception 'invalid: trip not found';
  end if;

  if v_trip.status = 'archived' then
    raise exception 'archived: archived trips cannot edit expenses';
  end if;

  select * into v_expense
  from public.expenses
  where id = p_expense_id and trip_id = p_trip_id
  for update;

  if not found then
    raise exception 'invalid: expense not found in this trip';
  end if;

  if v_expense.status = 'voided' then
    raise exception 'invalid: voided expenses cannot be edited';
  end if;

  if not v_is_admin and v_expense.created_by <> v_uid then
    raise exception 'forbidden: only trip admins or the expense creator can edit this expense';
  end if;

  if v_expense.version <> p_expected_version then
    raise exception 'conflict: expense was updated concurrently by another member';
  end if;

  if p_amount_minor is null or p_amount_minor <= 0 then
    raise exception 'invalid: amount_minor must be positive';
  end if;

  if p_paid_by is null or not exists (
    select 1 from public.trip_members tm
    where tm.trip_id = p_trip_id and tm.user_id = p_paid_by
  ) then
    raise exception 'invalid: payer must be a member of this trip';
  end if;

  if jsonb_typeof(p_splits) <> 'array' or jsonb_array_length(p_splits) = 0 then
    raise exception 'invalid: at least one participant split is required';
  end if;

  select
    count(*),
    count(distinct (elem ->> 'user_id')::uuid),
    coalesce(sum((elem ->> 'share_minor')::bigint), 0),
    bool_or(coalesce((elem ->> 'is_admin_override')::boolean, false))
  into v_split_count, v_distinct_users, v_split_sum, v_has_override
  from jsonb_array_elements(p_splits) as elem;

  if v_split_count <> v_distinct_users then
    raise exception 'invalid: duplicate participants in split';
  end if;

  if v_split_sum <> p_amount_minor then
    raise exception 'invalid: split shares sum does not match expense amount';
  end if;

  if exists (
    select 1 from jsonb_array_elements(p_splits) as elem
    where (elem ->> 'share_minor')::bigint < 0
  ) then
    raise exception 'invalid: negative split share is not permitted';
  end if;

  select count(*) into v_bad_member_count
  from jsonb_array_elements(p_splits) as elem
  where not exists (
    select 1 from public.trip_members tm
    where tm.trip_id = p_trip_id
      and tm.user_id = (elem ->> 'user_id')::uuid
  );

  if v_bad_member_count > 0 then
    raise exception 'invalid: all participants must belong to this trip';
  end if;

  if v_has_override then
    if not v_is_admin then
      raise exception 'forbidden: only trip admins may override membership eligibility';
    end if;
    if nullif(trim(coalesce(p_override_reason, '')), '') is null then
      raise exception 'invalid: administrative eligibility override requires a documented reason';
    end if;
  end if;

  select count(*) into v_ineligible_count
  from jsonb_array_elements(p_splits) as elem
  where coalesce((elem ->> 'is_admin_override')::boolean, false) = false
    and not public.is_user_eligible_at(p_trip_id, (elem ->> 'user_id')::uuid, p_expense_date);

  if v_ineligible_count > 0 then
    raise exception 'eligibility: one or more participants were not active members at the expense timestamp';
  end if;

  update public.expenses
  set
    title = trim(p_title),
    description = coalesce(p_description, ''),
    category = p_category,
    amount_minor = p_amount_minor,
    paid_by = p_paid_by,
    expense_date = p_expense_date,
    split_type = p_split_type,
    is_fixed_cost = coalesce(p_is_fixed_cost, false),
    notes = coalesce(p_notes, ''),
    eligibility_override_reason = case when v_has_override then trim(p_override_reason) else null end,
    version = version + 1
  where id = p_expense_id and trip_id = p_trip_id
  returning version into v_new_version;

  delete from public.expense_splits where expense_id = p_expense_id;

  insert into public.expense_splits (expense_id, trip_id, user_id, share_minor, is_admin_override)
  select
    p_expense_id,
    p_trip_id,
    (elem ->> 'user_id')::uuid,
    (elem ->> 'share_minor')::bigint,
    coalesce((elem ->> 'is_admin_override')::boolean, false)
  from jsonb_array_elements(p_splits) as elem;

  insert into public.activity_logs (trip_id, actor_id, action, entity_type, entity_id, metadata)
  values (
    p_trip_id,
    v_uid,
    'expense.updated',
    'expense',
    p_expense_id,
    jsonb_build_object(
      'title', left(trim(p_title), 80),
      'category', p_category,
      'split_type', p_split_type,
      'participant_count', v_split_count,
      'split_method_changed', v_expense.split_type <> p_split_type,
      'amount_changed', v_expense.amount_minor <> p_amount_minor
    )
  );

  return v_new_version;
end;
$$;

-- ----------------------------------------------------------------------------
-- 5. Auditable Expense Voiding RPC (preserves accounting history)
-- ----------------------------------------------------------------------------
create or replace function public.void_expense(
  p_trip_id uuid,
  p_expense_id uuid,
  p_expected_version integer default null
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_trip_status text;
  v_expense public.expenses%rowtype;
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
    raise exception 'archived: archived trips cannot void expenses';
  end if;

  select * into v_expense
  from public.expenses
  where id = p_expense_id and trip_id = p_trip_id
  for update;

  if not found then
    raise exception 'invalid: expense not found in this trip';
  end if;

  if v_expense.status = 'voided' then
    return v_expense.version;
  end if;

  if not public.is_trip_admin(p_trip_id) and v_expense.created_by <> v_uid then
    raise exception 'forbidden: only trip admins or the expense creator can void this expense';
  end if;

  if p_expected_version is not null and v_expense.version <> p_expected_version then
    raise exception 'conflict: expense was updated concurrently';
  end if;

  update public.expenses
  set
    status = 'voided',
    voided_by = v_uid,
    voided_at = timezone('utc', now()),
    version = version + 1
  where id = p_expense_id and trip_id = p_trip_id
  returning version into v_new_version;

  insert into public.activity_logs (trip_id, actor_id, action, entity_type, entity_id, metadata)
  values (
    p_trip_id,
    v_uid,
    'expense.voided',
    'expense',
    p_expense_id,
    jsonb_build_object('title', left(v_expense.title, 80))
  );

  return v_new_version;
end;
$$;

revoke all on function public.create_expense_with_splits(uuid, text, text, text, bigint, text, uuid, timestamptz, text, boolean, text, text, jsonb) from public;
revoke all on function public.update_expense_with_splits(uuid, uuid, integer, text, text, text, bigint, uuid, timestamptz, text, boolean, text, text, jsonb) from public;
revoke all on function public.void_expense(uuid, uuid, integer) from public;

grant execute on function public.create_expense_with_splits(uuid, text, text, text, bigint, text, uuid, timestamptz, text, boolean, text, text, jsonb) to authenticated;
grant execute on function public.update_expense_with_splits(uuid, uuid, integer, text, text, text, bigint, uuid, timestamptz, text, boolean, text, text, jsonb) to authenticated;
grant execute on function public.void_expense(uuid, uuid, integer) to authenticated;
