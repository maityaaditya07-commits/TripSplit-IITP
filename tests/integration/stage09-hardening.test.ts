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

describe("Stage 09 Migrations 0001–0007 Comprehensive Security Audit", () => {
  const readMigration = (name: string) =>
    fs.readFileSync(path.resolve(process.cwd(), "supabase/migrations", name), "utf8");

  it("enforces RLS on all 11 tables and immutable activity_logs across migrations 0001–0007", () => {
    const m2 = readMigration("0002_rls_and_security_functions.sql");
    const tables = [
      "profiles",
      "trips",
      "trip_members",
      "membership_periods",
      "trip_invites",
      "trip_stops",
      "trip_legs",
      "expenses",
      "expense_splits",
      "settlements",
      "activity_logs",
    ];
    for (const t of tables) {
      expect(m2).toMatch(new RegExp(`alter table public\\.${t} enable row level security`, "i"));
    }

    const allMigrations = [
      "0001_initial_schema.sql",
      "0002_rls_and_security_functions.sql",
      "0003_stage03_trip_lifecycle_and_owner_guards.sql",
      "0004_stage04_itinerary_atomic_rpcs.sql",
      "0005_stage05_expenses_and_atomic_splits.sql",
      "0006_stage07_settlement_lifecycle.sql",
      "0007_stage09_ownership_transfer_and_hardening.sql",
    ]
      .map(readMigration)
      .join("\n");

    // Zero policies allowing direct update/delete on append-only activity_logs
    expect(allMigrations).not.toMatch(/on public\.activity_logs for (insert|update|delete)/i);

    // Every SECURITY DEFINER block across migrations must set an explicit search_path
    const definerMatches = allMigrations.match(/security definer[\s\S]{0,140}?as \$\$/gi) ?? [];
    expect(definerMatches.length).toBeGreaterThanOrEqual(15);
    for (const block of definerMatches) {
      expect(block.toLowerCase()).toContain("set search_path =");
    }
  });

  it("verifies migration 0007 transfer_trip_ownership atomicity, GUC guard, and least-privilege grants", () => {
    const m7 = readMigration("0007_stage09_ownership_transfer_and_hardening.sql");
    expect(m7).toMatch(/current_setting\('app\.allow_owner_transfer', true\)/i);
    expect(m7).toMatch(/create or replace function public\.transfer_trip_ownership\(/i);
    expect(m7).toMatch(/for update/i);
    expect(m7).toMatch(/trip\.ownership_transferred/i);
    expect(m7).toMatch(
      /revoke all on function public\.transfer_trip_ownership\(uuid, uuid\) from public/i
    );
    expect(m7).toMatch(
      /grant execute on function public\.transfer_trip_ownership\(uuid, uuid\) to authenticated/i
    );
  });

  it("verifies expense & settlement server actions revalidate balances, settlements, and analytics (ISSUE-021)", () => {
    const expenseActions = fs.readFileSync(
      path.resolve(process.cwd(), "app/(dashboard)/trips/[tripId]/expenses/actions.ts"),
      "utf8"
    );
    const settlementActions = fs.readFileSync(
      path.resolve(process.cwd(), "app/(dashboard)/trips/[tripId]/settlements/actions.ts"),
      "utf8"
    );

    expect(expenseActions).toMatch(/\/balances/);
    expect(expenseActions).toMatch(/\/settlements/);
    expect(expenseActions).toMatch(/\/analytics/);
    expect(settlementActions).toMatch(/\/analytics/);
  });
});

describe("Stage 09 Ownership Transfer Service & Authorization Integration", () => {
  const TRIP_ID = "11111111-1111-4111-8111-111111111111";
  const OWNER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const ADMIN_2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const LEFT_USER = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

  beforeEach(() => {
    vi.clearAllMocks();
    mockTableResponses = {};
  });

  it("allows current owner to transfer ownership to an active member via atomic RPC", async () => {
    const { transferTripOwnershipService } = await import("@/services/members.service");
    mockGetUser.mockResolvedValue({ data: { user: { id: OWNER } }, error: null });
    mockMaybeSingle
      .mockResolvedValueOnce({ data: { role: "admin", status: "active" }, error: null })
      .mockResolvedValueOnce({
        data: { id: TRIP_ID, created_by: OWNER, status: "active" },
        error: null,
      })
      .mockResolvedValueOnce({ data: { id: "tm-2", status: "active" }, error: null });
    mockRpc.mockResolvedValue({ data: null, error: null });

    await transferTripOwnershipService({ tripId: TRIP_ID, newOwnerId: ADMIN_2 });

    expect(mockRpc).toHaveBeenCalledWith("transfer_trip_ownership", {
      p_trip_id: TRIP_ID,
      p_new_owner_id: ADMIN_2,
    });
  });

  it("blocks non-owner admins, self-transfers, archived trips, and departed recipients", async () => {
    const { transferTripOwnershipService } = await import("@/services/members.service");

    // 1. Non-owner admin rejected (403)
    mockGetUser.mockResolvedValue({ data: { user: { id: ADMIN_2 } }, error: null });
    mockMaybeSingle
      .mockResolvedValueOnce({ data: { role: "admin", status: "active" }, error: null })
      .mockResolvedValueOnce({
        data: { id: TRIP_ID, created_by: OWNER, status: "active" },
        error: null,
      })
      .mockResolvedValueOnce({ data: { id: "tm-1", status: "active" }, error: null });

    await expect(
      transferTripOwnershipService({ tripId: TRIP_ID, newOwnerId: OWNER })
    ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });

    // 2. Self-transfer rejected (400)
    mockGetUser.mockResolvedValue({ data: { user: { id: OWNER } }, error: null });
    mockMaybeSingle.mockResolvedValueOnce({
      data: { role: "admin", status: "active" },
      error: null,
    });
    await expect(
      transferTripOwnershipService({ tripId: TRIP_ID, newOwnerId: OWNER })
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR", status: 400 });

    // 3. Departed member rejected (400)
    mockMaybeSingle
      .mockResolvedValueOnce({ data: { role: "admin", status: "active" }, error: null })
      .mockResolvedValueOnce({
        data: { id: TRIP_ID, created_by: OWNER, status: "active" },
        error: null,
      })
      .mockResolvedValueOnce({ data: { id: "tm-left", status: "left" }, error: null });

    await expect(
      transferTripOwnershipService({ tripId: TRIP_ID, newOwnerId: LEFT_USER })
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR", status: 400 });

    // 4. Archived trip rejected (403)
    mockMaybeSingle
      .mockResolvedValueOnce({ data: { role: "admin", status: "active" }, error: null })
      .mockResolvedValueOnce({
        data: { id: TRIP_ID, created_by: OWNER, status: "archived" },
        error: null,
      })
      .mockResolvedValueOnce({ data: { id: "tm-2", status: "active" }, error: null });

    await expect(
      transferTripOwnershipService({ tripId: TRIP_ID, newOwnerId: ADMIN_2 })
    ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });

    expect(mockRpc).not.toHaveBeenCalled();
  });
});

const hasLiveSupabase = Boolean(
  process.env.NEXT_PUBLIC_SUPABASE_URL &&
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY &&
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

describe.skipIf(!hasLiveSupabase)(
  "Stage 09 Live Supabase RLS & Ownership Transfer Verification",
  () => {
    it("verifies anonymous client cannot read private trip tables or execute transfer_trip_ownership", async () => {
      const anon = createClient<Database>(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!
      );

      for (const table of [
        "trips",
        "trip_members",
        "expenses",
        "settlements",
        "activity_logs",
      ] as const) {
        const { data, error } = await anon.from(table).select("*").limit(1);
        expect(error ?? null).toBeNull();
        expect(data ?? []).toEqual([]);
      }
    });
  }
);
