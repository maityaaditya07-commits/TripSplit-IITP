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

describe("Stage 07 SQL Migration 0006 Security, Atomicity & Concurrency Audit", () => {
  const migration6 = fs.readFileSync(
    path.resolve(process.cwd(), "supabase/migrations/0006_stage07_settlement_lifecycle.sql"),
    "utf8"
  );

  it("defines 4 SECURITY DEFINER settlement RPCs with safe search_path, PUBLIC revoke, and row locking", () => {
    for (const fnName of [
      "record_settlement",
      "confirm_settlement",
      "dispute_settlement",
      "cancel_settlement",
    ]) {
      expect(migration6).toMatch(
        new RegExp(`create or replace function public\\.${fnName}\\b`, "i")
      );
      expect(migration6).toMatch(new RegExp(`revoke all on function public\\.${fnName}\\b`, "i"));
      expect(migration6).toMatch(
        new RegExp(`grant execute on function public\\.${fnName}\\b`, "i")
      );
    }

    const definerBlocks = migration6.match(/security definer[\s\S]{0,120}as \$\$/gi) ?? [];
    expect(definerBlocks.length).toBe(4);
    for (const block of definerBlocks) {
      expect(block.toLowerCase()).toContain("set search_path =");
    }

    expect(migration6).toMatch(/for update/i);
    expect(migration6).toMatch(/uq_settlements_trip_idempotency/i);
    expect(migration6).toMatch(/settlement\.recorded/i);
    expect(migration6).toMatch(/settlement\.confirmed/i);
    expect(migration6).toMatch(/settlement\.disputed/i);
    expect(migration6).toMatch(/settlement\.cancelled/i);
  });
});

describe("Stage 07 Settlements Service Authorization & Lifecycle Integration", () => {
  const TRIP_ID = "11111111-1111-4111-8111-111111111111";
  const OTHER_TRIP = "22222222-2222-4222-8222-222222222222";
  const SETTLEMENT_ID = "99999999-9999-4999-8999-999999999999";
  const ALEX = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const BEN = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const CHRIS = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  const OUTSIDER = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

  beforeEach(() => {
    vi.clearAllMocks();
    mockTableResponses = {
      trip_members: [
        { user_id: ALEX, role: "admin", status: "active" },
        { user_id: BEN, role: "member", status: "active" },
        { user_id: CHRIS, role: "member", status: "active" },
      ],
      membership_periods: [
        { user_id: ALEX, joined_at: "2026-12-01T00:00:00Z" },
        { user_id: BEN, joined_at: "2026-12-01T00:00:00Z" },
        { user_id: CHRIS, joined_at: "2026-12-01T00:00:00Z" },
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
          title: "Hotel",
          category: "accommodation",
          amount_minor: 200000,
          currency: "INR",
          paid_by: BEN,
          expense_date: "2026-12-01T10:00:00Z",
          split_type: "equal",
          status: "active",
        },
      ],
      expense_splits: [
        {
          id: "sp-1",
          expense_id: "exp-1",
          trip_id: TRIP_ID,
          user_id: ALEX,
          share_minor: 100000,
          is_admin_override: false,
        },
        {
          id: "sp-2",
          expense_id: "exp-1",
          trip_id: TRIP_ID,
          user_id: BEN,
          share_minor: 100000,
          is_admin_override: false,
        },
      ],
      settlements: [],
      activity_logs: [],
    };
  });

  it("allows an authorized member to record a repayment via RPC while rejecting client-tampered fields", async () => {
    const { recordSettlementService } = await import("@/services/settlements.service");
    mockGetUser.mockResolvedValue({ data: { user: { id: ALEX } }, error: null });
    mockMaybeSingle
      .mockResolvedValueOnce({ data: { role: "admin", status: "active" }, error: null })
      .mockResolvedValueOnce({ data: { base_currency: "INR", status: "active" }, error: null });
    mockRpc.mockResolvedValue({ data: SETTLEMENT_ID, error: null });

    const created = await recordSettlementService({
      tripId: TRIP_ID,
      toUserId: BEN,
      amountMinor: 40000,
      currency: "INR",
      notes: "UPI partial transfer",
      settledAt: null,
      idempotencyKey: "settle-key-12345678",
    });

    expect(created.settlementId).toBe(SETTLEMENT_ID);
    expect(mockRpc).toHaveBeenCalledWith("record_settlement", {
      p_trip_id: TRIP_ID,
      p_to_user_id: BEN,
      p_amount_minor: 40000,
      p_currency: "INR",
      p_notes: "UPI partial transfer",
      p_settled_at: null,
      p_idempotency_key: "settle-key-12345678",
    });

    // Reject client attempt to supply forbidden extra fields like status='confirmed'
    await expect(
      recordSettlementService({
        tripId: TRIP_ID,
        toUserId: BEN,
        amountMinor: 40000,
        currency: "INR",
        notes: "",
        settledAt: null,
        idempotencyKey: null,
        ...({ status: "confirmed" } as Record<string, unknown>),
      })
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR", status: 400 });
  });

  it("blocks non-members and unauthorized transition actors (confirm, dispute, cancel)", async () => {
    const {
      confirmSettlementService,
      disputeSettlementService,
      cancelSettlementService,
      getTripSettlementsWorkspaceService,
    } = await import("@/services/settlements.service");

    // Non-member reading cross-trip workspace
    mockGetUser.mockResolvedValue({ data: { user: { id: OUTSIDER } }, error: null });
    mockMaybeSingle.mockResolvedValueOnce({ data: null, error: null });
    await expect(getTripSettlementsWorkspaceService(OTHER_TRIP)).rejects.toMatchObject({
      code: "FORBIDDEN",
      status: 403,
    });

    // Wrong receiver trying to confirm Alex -> Ben settlement
    mockGetUser.mockResolvedValue({ data: { user: { id: CHRIS } }, error: null });
    mockMaybeSingle
      .mockResolvedValueOnce({ data: { role: "member", status: "active" }, error: null })
      .mockResolvedValueOnce({ data: { status: "active" }, error: null })
      .mockResolvedValueOnce({
        data: {
          id: SETTLEMENT_ID,
          trip_id: TRIP_ID,
          from_user_id: ALEX,
          to_user_id: BEN,
          recorded_by: ALEX,
          status: "recorded",
          version: 1,
        },
        error: null,
      });

    await expect(
      confirmSettlementService({
        tripId: TRIP_ID,
        settlementId: SETTLEMENT_ID,
        expectedVersion: 1,
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });

    // Wrong user trying to dispute
    mockMaybeSingle
      .mockResolvedValueOnce({ data: { role: "member", status: "active" }, error: null })
      .mockResolvedValueOnce({ data: { status: "active" }, error: null })
      .mockResolvedValueOnce({
        data: {
          id: SETTLEMENT_ID,
          trip_id: TRIP_ID,
          from_user_id: ALEX,
          to_user_id: BEN,
          recorded_by: ALEX,
          status: "recorded",
          version: 1,
        },
        error: null,
      });

    await expect(
      disputeSettlementService({
        tripId: TRIP_ID,
        settlementId: SETTLEMENT_ID,
        reason: "Not my payment",
        expectedVersion: 1,
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });

    // Receiver trying to cancel payer's recorded settlement or cancel an already confirmed settlement
    mockGetUser.mockResolvedValue({ data: { user: { id: ALEX } }, error: null });
    mockMaybeSingle
      .mockResolvedValueOnce({ data: { role: "admin", status: "active" }, error: null })
      .mockResolvedValueOnce({ data: { status: "active" }, error: null })
      .mockResolvedValueOnce({
        data: {
          id: SETTLEMENT_ID,
          trip_id: TRIP_ID,
          from_user_id: ALEX,
          to_user_id: BEN,
          recorded_by: ALEX,
          status: "confirmed",
          version: 2,
        },
        error: null,
      });

    await expect(
      cancelSettlementService({
        tripId: TRIP_ID,
        settlementId: SETTLEMENT_ID,
        expectedVersion: 2,
      })
    ).rejects.toMatchObject({ code: "CONFLICT", status: 409 });

    expect(mockRpc).not.toHaveBeenCalled();
  });

  it("loads pending/history settlements, audit events, and reconciled partial balances together", async () => {
    const { getTripSettlementsWorkspaceService } = await import("@/services/settlements.service");

    mockTableResponses.settlements = [
      {
        id: "st-confirmed",
        trip_id: TRIP_ID,
        from_user_id: ALEX,
        to_user_id: BEN,
        amount_minor: 40000,
        currency: "INR",
        status: "confirmed",
        recorded_by: ALEX,
        confirmed_by: BEN,
        confirmed_at: "2026-12-02T12:00:00Z",
        disputed_by: null,
        disputed_at: null,
        dispute_reason: null,
        cancelled_by: null,
        cancelled_at: null,
        settled_at: "2026-12-02T12:00:00Z",
        notes: "Part 1",
        version: 2,
        created_at: "2026-12-02T11:00:00Z",
        updated_at: "2026-12-02T12:00:00Z",
      },
      {
        id: "st-pending",
        trip_id: TRIP_ID,
        from_user_id: ALEX,
        to_user_id: BEN,
        amount_minor: 20000,
        currency: "INR",
        status: "recorded",
        recorded_by: ALEX,
        confirmed_by: null,
        confirmed_at: null,
        disputed_by: null,
        disputed_at: null,
        dispute_reason: null,
        cancelled_by: null,
        cancelled_at: null,
        settled_at: "2026-12-03T11:00:00Z",
        notes: "Part 2 awaiting confirmation",
        version: 1,
        created_at: "2026-12-03T11:00:00Z",
        updated_at: "2026-12-03T11:00:00Z",
      },
    ];
    mockTableResponses.activity_logs = [
      {
        id: "log-1",
        trip_id: TRIP_ID,
        actor_id: ALEX,
        action: "settlement.recorded",
        entity_type: "settlement",
        entity_id: "st-confirmed",
        metadata: { status: "recorded" },
        created_at: "2026-12-02T11:00:00Z",
      },
      {
        id: "log-2",
        trip_id: TRIP_ID,
        actor_id: BEN,
        action: "settlement.confirmed",
        entity_type: "settlement",
        entity_id: "st-confirmed",
        metadata: { status: "confirmed" },
        created_at: "2026-12-02T12:00:00Z",
      },
    ];

    mockGetUser.mockResolvedValue({ data: { user: { id: BEN } }, error: null });
    // Auth checks for getTripSettlementsWorkspaceService + nested getTripBalancesWorkspaceService
    mockMaybeSingle
      .mockResolvedValueOnce({ data: { role: "member", status: "active" }, error: null })
      .mockResolvedValueOnce({ data: { role: "member", status: "active" }, error: null })
      .mockResolvedValueOnce({
        data: {
          id: TRIP_ID,
          name: "Jaipur Trip",
          base_currency: "INR",
          status: "active",
          start_date: "2026-12-01",
          end_date: "2026-12-05",
        },
        error: null,
      })
      .mockResolvedValueOnce({
        data: {
          id: TRIP_ID,
          name: "Jaipur Trip",
          base_currency: "INR",
          status: "active",
        },
        error: null,
      });

    const ws = await getTripSettlementsWorkspaceService(TRIP_ID);
    expect(ws.pendingSettlements).toHaveLength(1);
    expect(ws.pendingSettlements[0]?.canConfirm).toBe(true);
    expect(ws.pendingSettlements[0]?.canDispute).toBe(true);
    expect(ws.pendingSettlements[0]?.canCancel).toBe(false);

    expect(ws.historySettlements).toHaveLength(1);
    expect(ws.historySettlements[0]?.auditEvents).toHaveLength(2);

    if (!ws.balances.ok) throw new Error("Expected reconciled balances");
    // ₹1,000 owed minus ₹400 confirmed (pending ₹200 must NOT apply) -> ₹600 remaining
    expect(ws.balances.summary.totalOutstandingMinor).toBe(60000);
  });
});

const hasLiveSupabase = Boolean(
  process.env.NEXT_PUBLIC_SUPABASE_URL &&
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY &&
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

describe.skipIf(!hasLiveSupabase)(
  "Stage 07 Live Supabase Settlements RPC & RLS Verification",
  () => {
    it("verifies unauthenticated callers cannot read settlements via RLS", async () => {
      const anon = createClient<Database>(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!
      );
      const { data, error } = await anon.from("settlements").select("id").limit(1);
      expect(error ?? null).toBeNull();
      expect(data ?? []).toEqual([]);
    });
  }
);
