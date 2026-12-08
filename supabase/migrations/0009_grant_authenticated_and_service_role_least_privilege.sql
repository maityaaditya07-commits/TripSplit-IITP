-- ============================================================================
-- Migration 0009: Explicit Least-Privilege Grants for CLI-Pushed Databases
-- When migrations 0001-0008 are applied via Supabase CLI (`cli_login_postgres`),
-- PostgreSQL does not inherit Supabase SQL Editor's default table privileges for
-- `authenticated` and `service_role`. This migration explicitly grants the
-- exact least-privilege table/column permissions expected by RLS and RPCs.
-- ============================================================================

grant usage on schema public to anon, authenticated, service_role;

-- Service role (server-side admin / maintenance only)
grant select, insert, update, delete on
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
to service_role;

grant usage, select on all sequences in schema public to service_role;

-- Anon role: zero direct table access (invite preview uses SECURITY DEFINER RPC)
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

-- Authenticated role: least-privilege per table
grant select, insert, update on public.profiles to authenticated;

grant select, insert, delete on public.trips to authenticated;
grant update (name, description, origin_name, destination_name, start_date, end_date)
  on public.trips to authenticated;

grant select, insert, update, delete on public.trip_stops, public.trip_legs to authenticated;

-- RPC-only financial, membership, and audit tables: SELECT only (RLS scoped)
grant select on
  public.trip_members,
  public.membership_periods,
  public.trip_invites,
  public.expenses,
  public.expense_splits,
  public.settlements,
  public.activity_logs
to authenticated;

revoke insert, update, delete on
  public.trip_members,
  public.membership_periods,
  public.trip_invites,
  public.expenses,
  public.expense_splits,
  public.settlements,
  public.activity_logs
from authenticated;
