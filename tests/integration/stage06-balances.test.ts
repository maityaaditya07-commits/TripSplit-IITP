import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";

const mockGetUser = vi.fn();
const mockMaybeSingle = vi.fn();
const mockRpc = vi.fn();
const mockInsert = vi.fn();
const mockUpdate = vi.fn();
const mockDelete = vi.fn();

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
  let rangeSlice: [number, number] | null = null;
  let limitCount: number | null = null;
  const gtFilters: Array<[string, unknown]> = [];
  const orders: Array<{ col: string; ascending: boolean }> = [];
  const chain: Record<string, unknown> = {
    select: () => chain,
    eq: () => chain,
    in: () => chain,
    gt: (col: string, val: unknown) => {
      gtFilters.push([col, val]);
      return chain;
    },
    order: (col: string, opts?: { ascending?: boolean }) => {
      orders.push({ col, ascending: opts?.ascending ?? true });
      return chain;
    },
    limit: (n: number) => {
      limitCount = n;
      return chain;
    },
    range: (from: number, to: number) => {
      rangeSlice = [from, to];
      return chain;
    },
    insert: mockInsert,
    update: mockUpdate,
    delete: mockDelete,
    maybeSingle: mockMaybeSingle,
    then: (resolve: (val: unknown) => void) => {
      let data = [
        ...((mockTableResponses[tableName] as Record<string, unknown>[] | undefined) ?? []),
      ];
      for (const [col, val] of gtFilters) {
        data = data.filter((r) => String(r[col] ?? "") > String(val));
      }
      if (orders.length > 0) {
        data.sort((a, b) => {
          for (const { col, ascending } of orders) {
            const av = String(a[col] ?? "");
            const bv = String(b[col] ?? "");
            if (av !== bv) return ascending ? av.localeCompare(bv) : bv.localeCompare(av);
          }
          return 0;
        });
      }
      if (rangeSlice) {
        data = data.slice(rangeSlice[0], rangeSlice[1] + 1);
      } else if (limitCount !== null) {
        data = data.slice(0, limitCount);
      }
      return resolve({ data, error: null });
    },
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

describe("Stage 06 RLS, Read-Only Settlement Boundary & Service Audit", () => {
  const migration2 = fs.readFileSync(
    path.resolve(process.cwd(), "supabase/migrations/0002_rls_and_security_functions.sql"),
    "utf8"
  );
  const balancesServiceSource = fs.readFileSync(
    path.resolve(process.cwd(), "services/balances.service.ts"),
    "utf8"
  );

  it("preserves member-scoped RLS on expenses, expense_splits, and settlements without mutation policies", () => {
    expect(migration2).toMatch(/create policy "expenses_select_member"/i);
    expect(migration2).toMatch(/create policy "expense_splits_select_member"/i);
    expect(migration2).toMatch(/create policy "settlements_select_member"/i);
    expect(balancesServiceSource).not.toMatch(/\.(insert|update|delete|upsert)\(/);
    expect(balancesServiceSource).not.toMatch(/\.rpc\(/);
  });
});

describe("Stage 06 Balances Service Integration & Security", () => {
  const TRIP_ID = "11111111-1111-4111-8111-111111111111";
  const OTHER_TRIP = "22222222-2222-4222-8222-222222222222";
  const ALEX = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const BEN = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const CHRIS = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  const OUTSIDER = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

  beforeEach(() => {
    vi.clearAllMocks();
    mockTableResponses = {
      trip_members: [
        { user_id: ALEX, role: "admin", status: "active" },
        { user_id: BEN, role: "member", status: "left" },
        { user_id: CHRIS, role: "member", status: "active" },
      ],
      membership_periods: [
        { user_id: ALEX, joined_at: "2026-12-01T00:00:00Z" },
        { user_id: BEN, joined_at: "2026-12-01T00:00:00Z" },
        { user_id: CHRIS, joined_at: "2026-12-01T00:00:00Z" },
        { user_id: CHRIS, joined_at: "2026-12-04T00:00:00Z" },
      ],
      profiles: [
        { id: ALEX, full_name: "Alex Sharma", avatar_url: null },
        { id: BEN, full_name: "Ben Roy", avatar_url: null },
        { id: CHRIS, full_name: "Chris Patel", avatar_url: null },
      ],
      expenses: [
        {
          id: "exp-1",
          trip_id: TRIP_ID,
          title: "Jaipur Hotel",
          category: "accommodation",
          amount_minor: 90000,
          currency: "INR",
          paid_by: ALEX,
          expense_date: "2026-12-02T12:00:00Z",
          split_type: "equal",
          status: "active",
        },
        {
          id: "exp-voided",
          trip_id: TRIP_ID,
          title: "Voided Safari",
          category: "activities",
          amount_minor: 500000,
          currency: "INR",
          paid_by: BEN,
          expense_date: "2026-12-03T12:00:00Z",
          split_type: "equal",
          status: "voided",
        },
      ],
      expense_splits: [
        {
          id: "sp-1",
          expense_id: "exp-1",
          trip_id: TRIP_ID,
          user_id: ALEX,
          share_minor: 30000,
          is_admin_override: false,
        },
        {
          id: "sp-2",
          expense_id: "exp-1",
          trip_id: TRIP_ID,
          user_id: BEN,
          share_minor: 30000,
          is_admin_override: false,
        },
        {
          id: "sp-3",
          expense_id: "exp-1",
          trip_id: TRIP_ID,
          user_id: CHRIS,
          share_minor: 30000,
          is_admin_override: false,
        },
        {
          id: "sp-v1",
          expense_id: "exp-voided",
          trip_id: TRIP_ID,
          user_id: ALEX,
          share_minor: 250000,
          is_admin_override: false,
        },
        {
          id: "sp-v2",
          expense_id: "exp-voided",
          trip_id: TRIP_ID,
          user_id: BEN,
          share_minor: 250000,
          is_admin_override: false,
        },
      ],
      settlements: [],
    };
  });

  it("computes reconciled balances and simplified suggestions for authorized members without creating settlements", async () => {
    const { getTripBalancesWorkspaceService } = await import("@/services/balances.service");
    mockGetUser.mockResolvedValue({ data: { user: { id: BEN } }, error: null });
    mockMaybeSingle
      .mockResolvedValueOnce({ data: { role: "member", status: "left" }, error: null })
      .mockResolvedValueOnce({
        data: {
          id: TRIP_ID,
          name: "Rajasthan Circuit",
          base_currency: "INR",
          status: "active",
          start_date: "2026-12-01",
          end_date: "2026-12-08",
        },
        error: null,
      });

    const result = await getTripBalancesWorkspaceService(TRIP_ID);

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("Expected reconciled balance response");

    expect(result.summary.totalSpentMinor).toBe(90000);
    expect(result.summary.excludedVoidedCount).toBe(1);
    expect(result.summary.sumOfNetBalancesMinor).toBe(0);
    expect(result.simplification.totalTransferMinor).toBe(60000);
    expect(result.simplification.transferCount).toBe(2);

    const byId = new Map(result.summary.memberBalances.map((m) => [m.userId, m]));
    expect(byId.get(ALEX)?.netMinor).toBe(60000);
    expect(byId.get(BEN)?.membershipStatus).toBe("left");
    expect(byId.get(BEN)?.netMinor).toBe(-30000);
    expect(byId.get(CHRIS)?.periodCount).toBe(2);
    expect(byId.get(CHRIS)?.netMinor).toBe(-30000);

    // Zero accidental database writes / settlement inserts
    expect(mockInsert).not.toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockDelete).not.toHaveBeenCalled();
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it("blocks non-members from reading trip balances (cross-trip authorization guard)", async () => {
    const { getTripBalancesWorkspaceService } = await import("@/services/balances.service");
    mockGetUser.mockResolvedValue({ data: { user: { id: OUTSIDER } }, error: null });
    mockMaybeSingle.mockResolvedValueOnce({ data: null, error: null });

    await expect(getTripBalancesWorkspaceService(OTHER_TRIP)).rejects.toMatchObject({
      code: "FORBIDDEN",
      status: 403,
    });
  });

  it("surfaces explicit reconciliation failures for currency mismatches or corrupted splits without silently repairing", async () => {
    const { getTripBalancesWorkspaceService } = await import("@/services/balances.service");
    mockGetUser.mockResolvedValue({ data: { user: { id: ALEX } }, error: null });
    mockMaybeSingle
      .mockResolvedValueOnce({ data: { role: "admin", status: "active" }, error: null })
      .mockResolvedValueOnce({
        data: {
          id: TRIP_ID,
          name: "Rajasthan Circuit",
          base_currency: "INR",
          status: "active",
          start_date: "2026-12-01",
          end_date: "2026-12-08",
        },
        error: null,
      });

    mockTableResponses.expense_splits = [
      {
        id: "sp-bad-currency",
        expense_id: "exp-bad-currency",
        trip_id: TRIP_ID,
        user_id: ALEX,
        share_minor: 5000,
        is_admin_override: false,
      },
    ];
    mockTableResponses.expenses = [
      {
        id: "exp-bad-currency",
        trip_id: TRIP_ID,
        title: "Foreign Charge",
        category: "food",
        amount_minor: 5000,
        currency: "USD",
        paid_by: ALEX,
        expense_date: "2026-12-02T12:00:00Z",
        split_type: "equal",
        status: "active",
      },
    ];

    const result = await getTripBalancesWorkspaceService(TRIP_ID);
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("Expected reconciliation failure");

    expect(result.reconciliationError.code).toBe("CURRENCY_MISMATCH");
    expect(result.reconciliationError.diagnostics?.expenseId).toBe("exp-bad-currency");
  });
});

const hasLiveSupabase = Boolean(
  process.env.NEXT_PUBLIC_SUPABASE_URL &&
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY &&
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

describe.skipIf(!hasLiveSupabase)("Stage 06 Live Supabase Balances & RLS Verification", () => {
  it("verifies live expenses, expense_splits, and settlements RLS visibility", async () => {
    const anon = createClient<Database>(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!
    );
    const { data, error } = await anon.from("expense_splits").select("id").limit(1);
    expect(error ?? null).toBeNull();
    expect(data ?? []).toEqual([]);
  });
});
