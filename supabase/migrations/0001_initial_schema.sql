-- ============================================================================
-- TripSplit Migration 0001: Core Relational Schema, Constraints & Indexes
-- ============================================================================
-- Financial rule: ALL monetary amounts are stored in integer minor units
-- (e.g., INR ₹100.50 -> 10050 paise) using BIGINT. Never use floating-point.

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- Reusable updated_at trigger function
-- ----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- 1. profiles
-- ----------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '' check (char_length(full_name) <= 120),
  avatar_url text check (avatar_url is null or char_length(avatar_url) <= 2048),
  phone text check (phone is null or phone ~ '^\+[1-9][0-9]{6,14}$'),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 2. trips
-- ----------------------------------------------------------------------------
create table if not exists public.trips (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 120),
  description text not null default '' check (char_length(description) <= 2000),
  origin_name text not null check (char_length(trim(origin_name)) between 1 and 160),
  destination_name text not null check (char_length(trim(destination_name)) between 1 and 160),
  start_date date not null,
  end_date date not null,
  base_currency text not null default 'INR' check (base_currency ~ '^[A-Z]{3}$'),
  status text not null default 'upcoming' check (status in ('upcoming', 'active', 'completed', 'archived')),
  created_by uuid not null references public.profiles(id) on delete restrict,
  closed_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint chk_trips_dates check (end_date >= start_date)
);

create index if not exists idx_trips_created_by on public.trips (created_by);
create index if not exists idx_trips_status on public.trips (status);

create trigger trg_trips_updated_at
  before update on public.trips
  for each row execute function public.set_updated_at();

create or replace function public.prevent_trip_owner_change()
returns trigger
language plpgsql
as $$
begin
  if new.created_by is distinct from old.created_by then
    raise exception 'Trip ownership cannot be reassigned directly.';
  end if;
  return new;
end;
$$;

create trigger trg_trips_immutable_owner
  before update on public.trips
  for each row execute function public.prevent_trip_owner_change();

-- ----------------------------------------------------------------------------
-- 3. trip_members (current relationship & role within a trip)
-- ----------------------------------------------------------------------------
create table if not exists public.trip_members (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'member' check (role in ('admin', 'member')),
  status text not null default 'active' check (status in ('active', 'left')),
  joined_at timestamptz not null default timezone('utc', now()),
  left_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint uq_trip_members_trip_user unique (trip_id, user_id),
  constraint chk_trip_members_dates check (left_at is null or left_at >= joined_at)
);

create index if not exists idx_trip_members_trip_id on public.trip_members (trip_id, status);
create index if not exists idx_trip_members_user_id on public.trip_members (user_id, status);

create trigger trg_trip_members_updated_at
  before update on public.trip_members
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 4. membership_periods (immutable historical participation intervals)
-- ----------------------------------------------------------------------------
create table if not exists public.membership_periods (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  trip_member_id uuid not null references public.trip_members(id) on delete cascade,
  joined_at timestamptz not null default timezone('utc', now()),
  left_at timestamptz,
  added_by uuid references public.profiles(id) on delete set null,
  leave_reason text check (leave_reason is null or char_length(leave_reason) <= 300),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint chk_membership_periods_dates check (left_at is null or left_at >= joined_at)
);

-- Guarantees at most one active (unclosed) period per user per trip.
create unique index if not exists idx_membership_periods_one_open
  on public.membership_periods (trip_id, user_id)
  where left_at is null;

create index if not exists idx_membership_periods_lookup
  on public.membership_periods (trip_id, user_id, joined_at, left_at);

create trigger trg_membership_periods_updated_at
  before update on public.membership_periods
  for each row execute function public.set_updated_at();

create or replace function public.prevent_overlapping_membership_periods()
returns trigger
language plpgsql
as $$
begin
  if exists (
    select 1
    from public.membership_periods mp
    where mp.trip_id = new.trip_id
      and mp.user_id = new.user_id
      and mp.id <> new.id
      and tstzrange(mp.joined_at, coalesce(mp.left_at, 'infinity'::timestamptz), '[)') &&
          tstzrange(new.joined_at, coalesce(new.left_at, 'infinity'::timestamptz), '[)')
  ) then
    raise exception 'Overlapping membership periods are not permitted for the same user and trip.';
  end if;
  return new;
end;
$$;

create trigger trg_membership_periods_no_overlap
  before insert or update on public.membership_periods
  for each row execute function public.prevent_overlapping_membership_periods();

-- ----------------------------------------------------------------------------
-- 5. trip_invites (cryptographic SHA-256 token hashes, single-use, expiring)
-- ----------------------------------------------------------------------------
create table if not exists public.trip_invites (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  invited_by uuid not null references public.profiles(id) on delete cascade,
  invite_email text check (invite_email is null or char_length(invite_email) <= 320),
  invite_token_hash text not null unique check (invite_token_hash ~ '^[a-f0-9]{64}$'),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'revoked', 'expired')),
  expires_at timestamptz not null,
  accepted_by uuid references public.profiles(id) on delete set null,
  accepted_at timestamptz,
  revoked_by uuid references public.profiles(id) on delete set null,
  revoked_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint chk_trip_invites_expiry check (expires_at > created_at)
);

create index if not exists idx_trip_invites_trip_status on public.trip_invites (trip_id, status);
create index if not exists idx_trip_invites_email on public.trip_invites (lower(invite_email)) where invite_email is not null;

create trigger trg_trip_invites_updated_at
  before update on public.trip_invites
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 6. trip_stops
-- ----------------------------------------------------------------------------
create table if not exists public.trip_stops (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 160),
  address text check (address is null or char_length(address) <= 300),
  latitude double precision check (latitude is null or (latitude >= -90 and latitude <= 90)),
  longitude double precision check (longitude is null or (longitude >= -180 and longitude <= 180)),
  sequence_order integer not null check (sequence_order >= 0),
  arrival_at timestamptz,
  departure_at timestamptz,
  stay_duration_minutes integer check (stay_duration_minutes is null or stay_duration_minutes >= 0),
  notes text not null default '' check (char_length(notes) <= 2000),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint chk_trip_stops_dates check (departure_at is null or arrival_at is null or departure_at >= arrival_at),
  constraint uq_trip_stops_order unique (trip_id, sequence_order) deferrable initially deferred
);

create index if not exists idx_trip_stops_trip_order on public.trip_stops (trip_id, sequence_order);

create trigger trg_trip_stops_updated_at
  before update on public.trip_stops
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 7. trip_legs
-- ----------------------------------------------------------------------------
create table if not exists public.trip_legs (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  from_stop_id uuid not null references public.trip_stops(id) on delete cascade,
  to_stop_id uuid not null references public.trip_stops(id) on delete cascade,
  transport_mode text not null default 'car' check (transport_mode in ('car', 'bus', 'train', 'flight', 'bike', 'walking')),
  distance_meters integer check (distance_meters is null or distance_meters >= 0),
  estimated_duration_minutes integer check (estimated_duration_minutes is null or estimated_duration_minutes >= 0),
  route_geometry jsonb,
  notes text not null default '' check (char_length(notes) <= 1000),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint chk_trip_legs_distinct_stops check (from_stop_id <> to_stop_id),
  constraint uq_trip_legs_pair unique (trip_id, from_stop_id, to_stop_id)
);

create index if not exists idx_trip_legs_trip_id on public.trip_legs (trip_id);

create trigger trg_trip_legs_updated_at
  before update on public.trip_legs
  for each row execute function public.set_updated_at();

create or replace function public.validate_trip_leg_stops()
returns trigger
language plpgsql
as $$
declare
  v_from_trip uuid;
  v_to_trip uuid;
begin
  select trip_id into v_from_trip from public.trip_stops where id = new.from_stop_id;
  select trip_id into v_to_trip from public.trip_stops where id = new.to_stop_id;

  if v_from_trip is null or v_to_trip is null or v_from_trip <> new.trip_id or v_to_trip <> new.trip_id then
    raise exception 'Trip leg endpoints must belong to the same trip.';
  end if;
  return new;
end;
$$;

create trigger trg_trip_legs_same_trip
  before insert or update on public.trip_legs
  for each row execute function public.validate_trip_leg_stops();

-- ----------------------------------------------------------------------------
-- 8. expenses (integer minor units only)
-- ----------------------------------------------------------------------------
create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 160),
  description text not null default '' check (char_length(description) <= 1000),
  category text not null check (category in ('stay', 'food', 'transport', 'activities', 'shopping', 'other')),
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  paid_by uuid not null references public.profiles(id) on delete restrict,
  expense_date timestamptz not null,
  split_type text not null default 'equal' check (split_type in ('equal', 'exact')),
  is_fixed_cost boolean not null default false,
  status text not null default 'active' check (status in ('active', 'voided')),
  eligibility_override_reason text check (eligibility_override_reason is null or char_length(eligibility_override_reason) <= 500),
  created_by uuid not null references public.profiles(id) on delete restrict,
  voided_by uuid references public.profiles(id) on delete set null,
  voided_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_expenses_trip_date on public.expenses (trip_id, expense_date desc);
create index if not exists idx_expenses_trip_status on public.expenses (trip_id, status);
create index if not exists idx_expenses_paid_by on public.expenses (paid_by);

create trigger trg_expenses_updated_at
  before update on public.expenses
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 9. expense_splits (immutable snapshot of allocations at write time)
-- ----------------------------------------------------------------------------
create table if not exists public.expense_splits (
  id uuid primary key default gen_random_uuid(),
  expense_id uuid not null references public.expenses(id) on delete cascade,
  trip_id uuid not null references public.trips(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete restrict,
  share_minor bigint not null check (share_minor >= 0),
  is_admin_override boolean not null default false,
  created_at timestamptz not null default timezone('utc', now()),
  constraint uq_expense_splits_expense_user unique (expense_id, user_id)
);

create index if not exists idx_expense_splits_trip_user on public.expense_splits (trip_id, user_id);
create index if not exists idx_expense_splits_expense_id on public.expense_splits (expense_id);

-- ----------------------------------------------------------------------------
-- 10. settlements (controlled repayment tracking)
-- ----------------------------------------------------------------------------
create table if not exists public.settlements (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  from_user_id uuid not null references public.profiles(id) on delete restrict,
  to_user_id uuid not null references public.profiles(id) on delete restrict,
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  status text not null default 'recorded' check (status in ('recorded', 'confirmed', 'cancelled')),
  recorded_by uuid not null references public.profiles(id) on delete restrict,
  confirmed_by uuid references public.profiles(id) on delete set null,
  cancelled_by uuid references public.profiles(id) on delete set null,
  settled_at timestamptz,
  notes text not null default '' check (char_length(notes) <= 500),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint chk_settlements_parties check (from_user_id <> to_user_id)
);

create index if not exists idx_settlements_trip_status on public.settlements (trip_id, status);

create trigger trg_settlements_updated_at
  before update on public.settlements
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 11. activity_logs (append-only trip audit trail)
-- ----------------------------------------------------------------------------
create table if not exists public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null check (char_length(trim(action)) between 2 and 80),
  entity_type text not null check (char_length(trim(entity_type)) between 2 and 60),
  entity_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_activity_logs_trip_created on public.activity_logs (trip_id, created_at desc);
