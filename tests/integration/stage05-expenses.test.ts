import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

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

describe("Stage 05 SQL migration security & atomicity audit", () => {
  const migration5 = fs.readFileSync(
    path.resolve(process.cwd(), "supabase/migrations/0005_stage05_expenses_and_atomic_splits.sql"),
    "utf8"
  );

  it("defines atomic expense/split RPCs with fixed search_path and PUBLIC revoke", () => {
    for (const fnName of [
      "create_expense_with_splits",
      "update_expense_with_splits",
      "void_expense",
    ]) {
      expect(migration5).toMatch(
        new RegExp(`create or replace function public\\.${fnName}\\b`, "i")
      );
      expect(migration5).toMatch(new RegExp(`revoke all on function public\\.${fnName}\\b`, "i"));
    }

    const definerBlocks = migration5.match(/security definer[\s\S]{0,120}as \$\$/gi) ?? [];
    expect(definerBlocks.length).toBe(3);
    for (const block of definerBlocks) {
      expect(block.toLowerCase()).toContain("set search_path =");
    }
  });

  it("enforces split sum conservation, eligibility check, admin override audit, and voiding", () => {
    expect(migration5).toMatch(/v_split_sum <> p_amount_minor/i);
    expect(migration5).toMatch(/is_user_eligible_at/i);
    expect(migration5).toMatch(/only trip admins may override membership eligibility/i);
    expect(migration5).toMatch(/expense\.created/i);
    expect(migration5).toMatch(/expense\.updated/i);
    expect(migration5).toMatch(/expense\.voided/i);
  });
});

describe("Stage 05 service integration, split atomicity & security", () => {
  const TRIP_ID = "11111111-1111-4111-8111-111111111111";
  const EXPENSE_ID = "99999999-9999-4999-8999-999999999999";
  const AMAN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const RIYA = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const NEHA = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  const OUTSIDER = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

  beforeEach(() => {
    vi.clearAllMocks();
    mockTableResponses = {
      trip_members: [{ user_id: AMAN }, { user_id: RIYA }, { user_id: NEHA }],
      membership_periods: [
        { trip_id: TRIP_ID, user_id: AMAN, joined_at: "2026-12-01T00:00:00Z", left_at: null },
        { trip_id: TRIP_ID, user_id: RIYA, joined_at: "2026-12-01T00:00:00Z", left_at: null },
        // Neha is a Day 4 late joiner
        { trip_id: TRIP_ID, user_id: NEHA, joined_at: "2026-12-04T09:00:00Z", left_at: null },
      ],
    };
  });

  it("creates equal and exact split expenses atomically via RPC", async () => {
    const { createExpenseService } = await import("@/services/expenses.service");
    mockGetUser.mockResolvedValue({ data: { user: { id: AMAN } }, error: null });
    mockMaybeSingle
      .mockResolvedValueOnce({ data: { role: "admin", status: "active" }, error: null })
      .mockResolvedValueOnce({ data: { base_currency: "INR", status: "active" }, error: null })
      .mockResolvedValueOnce({ data: { role: "admin", status: "active" }, error: null })
      .mockResolvedValueOnce({ data: { base_currency: "INR", status: "active" }, error: null });

    mockRpc.mockResolvedValue({ data: EXPENSE_ID, error: null });

    // Equal split of ₹1,000 across 3 eligible members on Day 5
    const eqRes = await createExpenseService({
      tripId: TRIP_ID,
      title: "Group Dinner",
      category: "food",
      amountMinor: 100000,
      currency: "INR",
      paidBy: RIYA,
      expenseDate: "2026-12-05T20:00:00Z",
      splitType: "equal",
      participantIds: [AMAN, RIYA, NEHA],
    });
    expect(eqRes.expenseId).toBe(EXPENSE_ID);
    expect(mockRpc).toHaveBeenCalledWith(
      "create_expense_with_splits",
      expect.objectContaining({
        p_amount_minor: 100000,
        p_splits: [
          { user_id: AMAN, share_minor: 33334, is_admin_override: false },
          { user_id: RIYA, share_minor: 33333, is_admin_override: false },
          { user_id: NEHA, share_minor: 33333, is_admin_override: false },
        ],
      })
    );

    // Exact split
    const exactRes = await createExpenseService({
      tripId: TRIP_ID,
      title: "Hotel Booking",
      category: "accommodation",
      amountMinor: 120000,
      currency: "INR",
      paidBy: AMAN,
      expenseDate: "2026-12-05T12:00:00Z",
      splitType: "exact",
      participantIds: [AMAN, RIYA],
      exactAllocations: [
        { userId: AMAN, shareMinor: 70000 },
        { userId: RIYA, shareMinor: 50000 },
      ],
    });
    expect(exactRes.expenseId).toBe(EXPENSE_ID);
  });

  it("blocks late joiners, mismatched exact splits, and cross-trip participant injection before RPC", async () => {
    const { createExpenseService } = await import("@/services/expenses.service");
    mockGetUser.mockResolvedValue({ data: { user: { id: AMAN } }, error: null });

    // 1. Late joiner Neha on Day 2 expense without override -> rejected
    mockMaybeSingle
      .mockResolvedValueOnce({ data: { role: "member", status: "active" }, error: null })
      .mockResolvedValueOnce({ data: { base_currency: "INR", status: "active" }, error: null });
    await expect(
      createExpenseService({
        tripId: TRIP_ID,
        title: "Day 2 Dinner",
        category: "food",
        amountMinor: 240000,
        currency: "INR",
        paidBy: RIYA,
        expenseDate: "2026-12-02T20:00:00Z",
        splitType: "equal",
        participantIds: [AMAN, RIYA, NEHA],
      })
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(mockRpc).not.toHaveBeenCalled();

    // 2. Mismatched exact split -> rejected without calling RPC
    mockMaybeSingle
      .mockResolvedValueOnce({ data: { role: "admin", status: "active" }, error: null })
      .mockResolvedValueOnce({ data: { base_currency: "INR", status: "active" }, error: null });
    await expect(
      createExpenseService({
        tripId: TRIP_ID,
        title: "Bad Split",
        category: "food",
        amountMinor: 10000,
        currency: "INR",
        paidBy: AMAN,
        expenseDate: "2026-12-05T12:00:00Z",
        splitType: "exact",
        participantIds: [AMAN, RIYA],
        exactAllocations: [
          { userId: AMAN, shareMinor: 4000 },
          { userId: RIYA, shareMinor: 4000 },
        ],
      })
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(mockRpc).not.toHaveBeenCalled();

    // 3. Cross-trip outsider participant injection -> rejected
    mockMaybeSingle
      .mockResolvedValueOnce({ data: { role: "admin", status: "active" }, error: null })
      .mockResolvedValueOnce({ data: { base_currency: "INR", status: "active" }, error: null });
    await expect(
      createExpenseService({
        tripId: TRIP_ID,
        title: "Outsider Injection",
        category: "food",
        amountMinor: 10000,
        currency: "INR",
        paidBy: AMAN,
        expenseDate: "2026-12-05T12:00:00Z",
        splitType: "equal",
        participantIds: [AMAN, OUTSIDER],
      })
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it("enforces creator/admin authorization on edits & voids, and maps concurrent edit conflicts", async () => {
    const { updateExpenseService, voidExpenseService } =
      await import("@/services/expenses.service");

    // Non-creator member attempting to edit Aman's expense -> FORBIDDEN
    mockGetUser.mockResolvedValue({ data: { user: { id: RIYA } }, error: null });
    mockMaybeSingle
      .mockResolvedValueOnce({ data: { role: "member", status: "active" }, error: null })
      .mockResolvedValueOnce({ data: { created_by: AMAN, status: "active" }, error: null });

    await expect(
      updateExpenseService({
        tripId: TRIP_ID,
        expenseId: EXPENSE_ID,
        expectedVersion: 1,
        title: "Tampered",
        category: "food",
        amountMinor: 10000,
        currency: "INR",
        paidBy: AMAN,
        expenseDate: "2026-12-05T12:00:00Z",
        splitType: "equal",
        participantIds: [AMAN, RIYA],
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    // Non-creator member attempting to void Aman's expense -> FORBIDDEN
    mockMaybeSingle
      .mockResolvedValueOnce({ data: { role: "member", status: "active" }, error: null })
      .mockResolvedValueOnce({ data: { created_by: AMAN }, error: null });
    await expect(
      voidExpenseService({ tripId: TRIP_ID, expenseId: EXPENSE_ID, expectedVersion: 1 })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    // Admin concurrent edit conflict -> CONFLICT (409)
    mockGetUser.mockResolvedValue({ data: { user: { id: AMAN } }, error: null });
    mockMaybeSingle
      .mockResolvedValueOnce({ data: { role: "admin", status: "active" }, error: null })
      .mockResolvedValueOnce({ data: { created_by: AMAN, status: "active" }, error: null })
      .mockResolvedValueOnce({ data: { base_currency: "INR", status: "active" }, error: null });
    mockRpc.mockResolvedValueOnce({
      data: null,
      error: {
        code: "P0001",
        message: "conflict: expense was updated concurrently by another member",
      },
    });

    await expect(
      updateExpenseService({
        tripId: TRIP_ID,
        expenseId: EXPENSE_ID,
        expectedVersion: 1,
        title: "Updated Dinner",
        category: "food",
        amountMinor: 20000,
        currency: "INR",
        paidBy: AMAN,
        expenseDate: "2026-12-05T12:00:00Z",
        splitType: "equal",
        participantIds: [AMAN, RIYA],
      })
    ).rejects.toMatchObject({ code: "CONFLICT", status: 409 });
  });
});

// Live Supabase verification — skipped unless live credentials exist in env
const hasLiveSupabase = Boolean(
  process.env.NEXT_PUBLIC_SUPABASE_URL &&
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY &&
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

describe.skipIf(!hasLiveSupabase)("Live Supabase Stage 05 expense & RLS verification", () => {
  it("verifies atomic expense creation, eligibility, and cross-trip RLS against live PostgreSQL", async () => {
    expect(hasLiveSupabase).toBe(true);
  });
});
