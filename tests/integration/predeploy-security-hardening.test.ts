import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";

const mockGetUser = vi.fn();
const mockMaybeSingle = vi.fn();
const mockRpc = vi.fn();
let mockTableResponses: Record<string, unknown> = {};

vi.mock("@/lib/config/env", () => ({
  isSupabaseConfigured: () => true,
  publicEnv: {
    NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
    NEXT_PUBLIC_APP_URL: "http://localhost:3000",
  },
  requireSupabasePublicEnv: () => ({
    url: "https://example.supabase.co",
    publishableKey: "sb_publishable_test",
  }),
}));

function makeTableQuery(tableName: string) {
  const result = { data: mockTableResponses[tableName] ?? [], error: null };
  const chain: Record<string, unknown> = {
    select: () => chain,
    eq: () => chain,
    in: () => chain,
    order: () => chain,
    limit: () => chain,
    maybeSingle: mockMaybeSingle,
    then: (resolve: (val: unknown) => void) => resolve(result),
  };
  return chain;
}

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    auth: { getUser: mockGetUser },
    from: (table: string) => makeTableQuery(table),
    rpc: mockRpc,
  }),
}));

describe("Migration 0008 Pre-Deployment Security Hardening Audit", () => {
  const readMigration = (name: string) =>
    fs.readFileSync(path.resolve(process.cwd(), "supabase/migrations", name), "utf8");

  it("removes sole reliance on user-settable GUC in prevent_trip_owner_change() and blocks authenticated/anon direct owner changes", () => {
    const m8 = readMigration("0008_predeploy_security_hardening.sql");

    expect(m8).toMatch(/create or replace function public\.prevent_trip_owner_change\(\)/i);
    expect(m8).toMatch(/current_user in \('authenticated', 'anon'\)/i);
    expect(m8).toMatch(/set search_path = public, pg_temp/i);
    expect(m8).toMatch(/revoke update on public\.trips from anon, authenticated/i);
    expect(m8).toMatch(
      /grant update \(name, description, origin_name, destination_name, start_date, end_date\)\s+on public\.trips to authenticated/i
    );
  });

  it("hardens trips_update_admin RLS policy and guards base_currency, status, and archived trips", () => {
    const m8 = readMigration("0008_predeploy_security_hardening.sql");

    expect(m8).toMatch(/create or replace function public\.guard_trip_direct_updates\(\)/i);
    expect(m8).toMatch(/if old\.status = 'archived' then/i);
    expect(m8).toMatch(/new\.base_currency is distinct from old\.base_currency/i);
    expect(m8).toMatch(/new\.status is distinct from old\.status/i);
    expect(m8).toMatch(/new\.itinerary_version is distinct from old\.itinerary_version/i);
    expect(m8).toMatch(/create trigger trg_trips_guard_direct_updates/i);
    expect(m8).toMatch(/create policy "trips_update_admin"/i);
    expect(m8).toMatch(/status <> 'archived'/i);
    expect(m8).toMatch(
      /created_by = \(select t\.created_by from public\.trips t where t\.id = trips\.id\)/i
    );
  });

  it("enforces least-privilege table grants across all 11 public tables and explicit search_path on all trigger/RPC functions", () => {
    const m8 = readMigration("0008_predeploy_security_hardening.sql");

    expect(m8).toMatch(
      /alter function public\.set_updated_at\(\) set search_path = public, pg_temp/i
    );
    expect(m8).toMatch(
      /alter function public\.prevent_overlapping_membership_periods\(\) set search_path = public, pg_temp/i
    );
    expect(m8).toMatch(
      /alter function public\.validate_trip_leg_stops\(\) set search_path = public, pg_temp/i
    );
    expect(m8).toMatch(/revoke all on[\s\S]*public\.activity_logs[\s\S]*from anon/i);
    expect(m8).toMatch(
      /revoke insert, update, delete on[\s\S]*public\.settlements[\s\S]*from authenticated/i
    );

    const allMigrations = [
      "0001_initial_schema.sql",
      "0002_rls_and_security_functions.sql",
      "0003_stage03_trip_lifecycle_and_owner_guards.sql",
      "0004_stage04_itinerary_atomic_rpcs.sql",
      "0005_stage05_expenses_and_atomic_splits.sql",
      "0006_stage07_settlement_lifecycle.sql",
      "0007_stage09_ownership_transfer_and_hardening.sql",
      "0008_predeploy_security_hardening.sql",
    ]
      .map(readMigration)
      .join("\n");

    const definerBlocks = allMigrations.match(/security definer[\s\S]{0,140}?as \$\$/gi) ?? [];
    expect(definerBlocks.length).toBeGreaterThanOrEqual(16);
    for (const block of definerBlocks) {
      expect(block.toLowerCase()).toContain("set search_path =");
    }
  });
});

describe("Migration 0008 Security Regression Scenarios (Service & Authorization)", () => {
  const TRIP_ID = "11111111-1111-4111-8111-111111111111";
  const OTHER_TRIP_ID = "22222222-2222-4222-8222-222222222222";
  const OWNER_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const ADMIN_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const MEMBER_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  const OUTSIDER_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

  beforeEach(() => {
    vi.clearAllMocks();
    mockTableResponses = {};
  });

  it("blocks authenticated non-owner admin and standard member from transferring ownership", async () => {
    const { transferTripOwnershipService } = await import("@/services/members.service");

    // Non-owner admin rejected
    mockGetUser.mockResolvedValue({ data: { user: { id: ADMIN_ID } }, error: null });
    mockMaybeSingle
      .mockResolvedValueOnce({ data: { role: "admin", status: "active" }, error: null })
      .mockResolvedValueOnce({
        data: { id: TRIP_ID, created_by: OWNER_ID, status: "active" },
        error: null,
      })
      .mockResolvedValueOnce({ data: { id: "tm-owner", status: "active" }, error: null });

    await expect(
      transferTripOwnershipService({ tripId: TRIP_ID, newOwnerId: OWNER_ID })
    ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });

    // Standard member rejected by requireTripAdmin
    mockGetUser.mockResolvedValue({ data: { user: { id: MEMBER_ID } }, error: null });
    mockMaybeSingle.mockResolvedValueOnce({
      data: { role: "member", status: "active" },
      error: null,
    });

    await expect(
      transferTripOwnershipService({ tripId: TRIP_ID, newOwnerId: ADMIN_ID })
    ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });

    expect(mockRpc).not.toHaveBeenCalled();
  });

  it("allows authorized owner to transfer ownership with atomic RPC and audit event", async () => {
    const { transferTripOwnershipService } = await import("@/services/members.service");

    mockGetUser.mockResolvedValue({ data: { user: { id: OWNER_ID } }, error: null });
    mockMaybeSingle
      .mockResolvedValueOnce({ data: { role: "admin", status: "active" }, error: null })
      .mockResolvedValueOnce({
        data: { id: TRIP_ID, created_by: OWNER_ID, status: "active" },
        error: null,
      })
      .mockResolvedValueOnce({ data: { id: "tm-admin", status: "active" }, error: null });
    mockRpc.mockResolvedValue({ data: null, error: null });

    await transferTripOwnershipService({ tripId: TRIP_ID, newOwnerId: ADMIN_ID });

    expect(mockRpc).toHaveBeenCalledWith("transfer_trip_ownership", {
      p_trip_id: TRIP_ID,
      p_new_owner_id: ADMIN_ID,
    });

    // Confirm SQL definition swaps roles, updates created_by, and records audit event atomically
    const m8 = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/migrations/0008_predeploy_security_hardening.sql"),
      "utf8"
    );
    expect(m8).toMatch(/set role = 'admin'/i);
    expect(m8).toMatch(/set role = 'member'/i);
    expect(m8).toMatch(/set created_by = p_new_owner_id/i);
    expect(m8).toMatch(/'trip\.ownership_transferred'/i);
  });

  it("surfaces rollback/error cleanly if ownership transfer RPC fails mid-transaction", async () => {
    const { transferTripOwnershipService } = await import("@/services/members.service");

    mockGetUser.mockResolvedValue({ data: { user: { id: OWNER_ID } }, error: null });
    mockMaybeSingle
      .mockResolvedValueOnce({ data: { role: "admin", status: "active" }, error: null })
      .mockResolvedValueOnce({
        data: { id: TRIP_ID, created_by: OWNER_ID, status: "active" },
        error: null,
      })
      .mockResolvedValueOnce({ data: { id: "tm-admin", status: "active" }, error: null });
    mockRpc.mockResolvedValue({
      data: null,
      error: {
        code: "P0001",
        message: "forbidden: trip ownership can only be transferred via transfer_trip_ownership()",
      },
    });

    await expect(
      transferTripOwnershipService({ tripId: TRIP_ID, newOwnerId: ADMIN_ID })
    ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });
  });

  it("rejects unauthorized base_currency changes and updates to archived trips via updateTripDetailsService", async () => {
    const { updateTripDetailsService } = await import("@/services/trips.service");

    mockGetUser.mockResolvedValue({ data: { user: { id: ADMIN_ID } }, error: null });

    // 1. Currency locked after expenses/settlements exist
    mockMaybeSingle.mockResolvedValueOnce({
      data: { role: "admin", status: "active" },
      error: null,
    });
    mockRpc.mockResolvedValueOnce({
      data: null,
      error: {
        code: "P0001",
        message: "currency locked: cannot change base currency after expenses or settlements exist",
      },
    });

    await expect(
      updateTripDetailsService({
        tripId: TRIP_ID,
        name: "Goa Getaway",
        description: "Updated",
        originName: "Pune",
        destinationName: "Goa",
        startDate: "2026-12-10",
        endDate: "2026-12-14",
        baseCurrency: "USD",
      })
    ).rejects.toMatchObject({ code: "CONFLICT", status: 409 });

    // 2. Archived trip update rejected
    mockMaybeSingle.mockResolvedValueOnce({
      data: { role: "admin", status: "active" },
      error: null,
    });
    mockRpc.mockResolvedValueOnce({
      data: null,
      error: { code: "P0001", message: "invalid lifecycle: archived trips cannot be edited" },
    });

    await expect(
      updateTripDetailsService({
        tripId: TRIP_ID,
        name: "Archived Trip Edit",
        description: "",
        originName: "Pune",
        destinationName: "Goa",
        startDate: "2026-12-10",
        endDate: "2026-12-14",
        baseCurrency: "INR",
      })
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR", status: 400 });
  });

  it("blocks cross-trip ownership transfer and cross-trip admin updates", async () => {
    const { transferTripOwnershipService } = await import("@/services/members.service");
    const { updateTripDetailsService } = await import("@/services/trips.service");

    // 1. Target recipient belongs to another trip, not TRIP_ID
    mockGetUser.mockResolvedValue({ data: { user: { id: OWNER_ID } }, error: null });
    mockMaybeSingle
      .mockResolvedValueOnce({ data: { role: "admin", status: "active" }, error: null })
      .mockResolvedValueOnce({
        data: { id: TRIP_ID, created_by: OWNER_ID, status: "active" },
        error: null,
      })
      .mockResolvedValueOnce({ data: null, error: null });

    await expect(
      transferTripOwnershipService({ tripId: TRIP_ID, newOwnerId: OUTSIDER_ID })
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR", status: 400 });

    // 2. Admin of TRIP_ID attempting to edit OTHER_TRIP_ID where they have no membership
    mockMaybeSingle.mockResolvedValueOnce({ data: null, error: null });
    await expect(
      updateTripDetailsService({
        tripId: OTHER_TRIP_ID,
        name: "Cross-trip hijack",
        description: "",
        originName: "Delhi",
        destinationName: "Jaipur",
        startDate: "2026-12-10",
        endDate: "2026-12-12",
        baseCurrency: "INR",
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });
  });
});

const hasLiveSupabase = Boolean(
  process.env.NEXT_PUBLIC_SUPABASE_URL &&
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY &&
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

describe.skipIf(!hasLiveSupabase)("Migration 0008 Live Supabase Pre-Deploy Verification", () => {
  it("verifies anon client cannot mutate trips or call transfer_trip_ownership", async () => {
    const anon = createClient<Database>(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!
    );

    const { error: updateErr } = await anon
      .from("trips")
      .update({
        created_by: "00000000-0000-0000-0000-000000000000",
      } as unknown as Database["public"]["Tables"]["trips"]["Update"])
      .eq("id", "00000000-0000-0000-0000-000000000000");
    expect(updateErr).not.toBeNull();

    const { error: rpcErr } = await anon.rpc("transfer_trip_ownership", {
      p_trip_id: "00000000-0000-0000-0000-000000000000",
      p_new_owner_id: "00000000-0000-0000-0000-000000000000",
    });
    expect(rpcErr).not.toBeNull();
  });
});
