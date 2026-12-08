import { beforeEach, describe, expect, it, vi } from "vitest";
import { fetchAllByKeyset, fetchAllPaginated } from "@/lib/supabase/pagination";

const mockGetUser = vi.fn();
const mockMaybeSingle = vi.fn();
const recordedSelects: Array<{
  table: string;
  columns: string;
  eqCalls: Array<[string, unknown]>;
  inCalls: Array<[string, unknown]>;
}> = [];
let mockTableResponses: Record<string, unknown[]> = {};
let mockTableErrorOnRangeFrom: Record<string, number> = {};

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

function makePaginatedMockQuery(tableName: string) {
  let columns = "*";
  let rangeSlice: [number, number] | null = null;
  let limitCount: number | null = null;
  const eqCalls: Array<[string, unknown]> = [];
  const inCalls: Array<[string, unknown]> = [];
  const gtCalls: Array<[string, unknown]> = [];
  const orders: Array<{ col: string; ascending: boolean }> = [];

  const chain: Record<string, unknown> = {
    select: (cols: string) => {
      columns = cols;
      return chain;
    },
    eq: (col: string, val: unknown) => {
      eqCalls.push([col, val]);
      return chain;
    },
    neq: () => chain,
    gt: (col: string, val: unknown) => {
      gtCalls.push([col, val]);
      return chain;
    },
    gte: () => chain,
    lte: () => chain,
    or: () => chain,
    in: (col: string, val: unknown) => {
      inCalls.push([col, val]);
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
      recordedSelects.push({ table: tableName, columns, eqCalls, inCalls });
      const errFrom = mockTableErrorOnRangeFrom[tableName];
      if (
        errFrom !== undefined &&
        ((rangeSlice && rangeSlice[0] >= errFrom) || (gtCalls.length > 0 && errFrom > 0))
      ) {
        return resolve({
          data: null,
          count: null,
          error: { code: "57014", message: "simulated page read failure" },
        });
      }
      let rows = [
        ...((mockTableResponses[tableName] as Record<string, unknown>[] | undefined) ?? []),
      ];
      for (const [col, val] of gtCalls) {
        rows = rows.filter((r) => String(r[col] ?? "") > String(val));
      }
      if (orders.length > 0) {
        rows.sort((a, b) => {
          for (const { col, ascending } of orders) {
            const av = String(a[col] ?? "");
            const bv = String(b[col] ?? "");
            if (av !== bv) return ascending ? av.localeCompare(bv) : bv.localeCompare(av);
          }
          return 0;
        });
      }
      const total = rows.length;
      if (rangeSlice) {
        rows = rows.slice(rangeSlice[0], rangeSlice[1] + 1);
      } else if (limitCount !== null) {
        rows = rows.slice(0, limitCount);
      }
      return resolve({ data: rows, count: total, error: null });
    },
  };
  return chain;
}

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    auth: { getUser: mockGetUser },
    from: (table: string) => makePaginatedMockQuery(table),
  }),
}));

describe("Phase 1: Chunked PostgREST Pagination Helper", () => {
  it("retrieves 0, 999, 1000, 1001, and 5000 rows without omission across page boundaries", async () => {
    for (const total of [0, 999, 1000, 1001, 5000]) {
      const source = Array.from({ length: total }, (_, idx) => ({ id: `row-${idx}`, val: idx }));
      let calls = 0;
      const rows = await fetchAllPaginated(
        async (from, to) => {
          calls += 1;
          return { data: source.slice(from, to + 1), error: null };
        },
        { pageSize: 1000, dedupeKey: (r) => r.id }
      );
      expect(rows).toHaveLength(total);
      expect(rows[0]?.val).toBe(total > 0 ? 0 : undefined);
      expect(rows[total - 1]?.val).toBe(total > 0 ? total - 1 : undefined);
      expect(calls).toBe(Math.floor(total / 1000) + 1);
    }
  });

  it("deduplicates overlapping records if concurrent writes shift page offsets", async () => {
    const pages = [
      [{ id: "a" }, { id: "b" }, { id: "c" }],
      [{ id: "c" }, { id: "d" }], // "c" duplicated across boundary
    ];
    let idx = 0;
    const rows = await fetchAllPaginated(async () => ({ data: pages[idx++] ?? [], error: null }), {
      pageSize: 3,
      dedupeKey: (r) => r.id,
    });
    expect(rows.map((r) => r.id)).toEqual(["a", "b", "c", "d"]);
  });

  it("throws immediately when a subsequent page returns a database error", async () => {
    await expect(
      fetchAllPaginated(
        async (from) => {
          if (from === 0) {
            return { data: Array.from({ length: 1000 }, (_, i) => ({ id: `${i}` })), error: null };
          }
          return { data: null, error: { code: "57014", message: "timeout on page 2" } };
        },
        { pageSize: 1000, errorMessage: "Page 2 failed." }
      )
    ).rejects.toMatchObject({ message: "Page 2 failed." });
  });
});

describe("Phases 1 & 2: Service Pagination & Indexed Inner-Join Participant Filter", () => {
  const TRIP_ID = "11111111-1111-4111-8111-111111111111";
  const U1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const U2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

  beforeEach(() => {
    vi.clearAllMocks();
    recordedSelects.length = 0;
    mockTableResponses = {};
    mockTableErrorOnRangeFrom = {};
  });

  it("reconciles >1000 expenses, >2000 splits, and >1000 settlements across multiple pages in getTripBalancesWorkspaceService", async () => {
    const { getTripBalancesWorkspaceService } = await import("@/services/balances.service");

    const expenseCount = 1005;
    const expenses = Array.from({ length: expenseCount }, (_, i) => ({
      id: `exp-${String(i).padStart(4, "0")}`,
      trip_id: TRIP_ID,
      title: `Expense ${i}`,
      category: "food",
      amount_minor: 200,
      currency: "INR",
      paid_by: U1,
      expense_date: "2026-12-02T10:00:00Z",
      split_type: "equal",
      status: "active",
    }));
    const splits = expenses.flatMap((e) => [
      {
        id: `${e.id}-s1`,
        expense_id: e.id,
        trip_id: TRIP_ID,
        user_id: U1,
        share_minor: 100,
        is_admin_override: false,
      },
      {
        id: `${e.id}-s2`,
        expense_id: e.id,
        trip_id: TRIP_ID,
        user_id: U2,
        share_minor: 100,
        is_admin_override: false,
      },
    ]);
    const settlements = Array.from({ length: 1002 }, (_, i) => ({
      id: `set-${String(i).padStart(4, "0")}`,
      trip_id: TRIP_ID,
      from_user_id: U2,
      to_user_id: U1,
      amount_minor: 10,
      currency: "INR",
      status: "confirmed",
    }));

    mockTableResponses = {
      trip_members: [
        { user_id: U1, role: "admin", status: "active" },
        { user_id: U2, role: "member", status: "active" },
      ],
      membership_periods: [
        { id: "mp-1", user_id: U1, joined_at: "2026-12-01T00:00:00Z" },
        { id: "mp-2", user_id: U2, joined_at: "2026-12-01T00:00:00Z" },
      ],
      expenses,
      expense_splits: splits,
      settlements,
      profiles: [
        { id: U1, full_name: "Aman", avatar_url: null },
        { id: U2, full_name: "Riya", avatar_url: null },
      ],
    };

    mockGetUser.mockResolvedValue({ data: { user: { id: U1 } }, error: null });
    mockMaybeSingle
      .mockResolvedValueOnce({ data: { role: "admin", status: "active" }, error: null })
      .mockResolvedValueOnce({
        data: {
          id: TRIP_ID,
          name: "Large Ledger Trip",
          base_currency: "INR",
          status: "active",
          start_date: "2026-12-01",
          end_date: "2026-12-10",
        },
        error: null,
      });

    const result = await getTripBalancesWorkspaceService(TRIP_ID);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("Expected reconciled balance result");

    // 1005 * 200 = 201,000 total spent; U2 owed 100,500 minus 1002 * 10 = 10,020 settled = -90,480
    expect(result.summary.activeExpenseCount).toBe(1005);
    expect(result.summary.totalSpentMinor).toBe(201000);
    expect(result.summary.confirmedSettlementCount).toBe(1002);
    expect(result.summary.isReconciled).toBe(true);
    const u2Bal = result.summary.memberBalances.find((m) => m.userId === U2);
    expect(u2Bal?.netMinor).toBe(-90480);
  });

  it("fails closed when page 2 of expense_splits errors during balance loading", async () => {
    const { getTripBalancesWorkspaceService } = await import("@/services/balances.service");

    const expenses = Array.from({ length: 1000 }, (_, i) => ({
      id: `exp-${i}`,
      trip_id: TRIP_ID,
      title: `Expense ${i}`,
      category: "food",
      amount_minor: 100,
      currency: "INR",
      paid_by: U1,
      expense_date: "2026-12-02T10:00:00Z",
      split_type: "equal",
      status: "active",
    }));
    const splits = Array.from({ length: 1005 }, (_, i) => ({
      id: `sp-${i}`,
      expense_id: `exp-${i % 1000}`,
      trip_id: TRIP_ID,
      user_id: U1,
      share_minor: 100,
      is_admin_override: false,
    }));

    mockTableResponses = {
      trip_members: [{ user_id: U1, role: "admin", status: "active" }],
      membership_periods: [{ id: "mp-1", user_id: U1, joined_at: "2026-12-01T00:00:00Z" }],
      expenses,
      expense_splits: splits,
      settlements: [],
    };
    mockTableErrorOnRangeFrom = { expense_splits: 1000 };

    mockGetUser.mockResolvedValue({ data: { user: { id: U1 } }, error: null });
    mockMaybeSingle
      .mockResolvedValueOnce({ data: { role: "admin", status: "active" }, error: null })
      .mockResolvedValueOnce({
        data: {
          id: TRIP_ID,
          name: "Err Trip",
          base_currency: "INR",
          status: "active",
          start_date: "2026-12-01",
          end_date: "2026-12-10",
        },
        error: null,
      });

    await expect(getTripBalancesWorkspaceService(TRIP_ID)).rejects.toThrow();
  });

  it("filters expenses by participant via PostgREST inner join without .in(id, ...) URL bloat", async () => {
    const { getTripExpensesWorkspaceService } = await import("@/services/expenses.service");

    mockTableResponses = {
      trip_members: [
        { user_id: U1, role: "admin", status: "active" },
        { user_id: U2, role: "member", status: "active" },
      ],
      membership_periods: [
        { trip_id: TRIP_ID, user_id: U1, joined_at: "2026-12-01T00:00:00Z", left_at: null },
      ],
      profiles: [{ id: U1, full_name: "Aman" }],
      expenses: [
        {
          id: "exp-match",
          trip_id: TRIP_ID,
          title: "Dinner",
          description: "",
          category: "food",
          amount_minor: 5000,
          currency: "INR",
          paid_by: U1,
          expense_date: "2026-12-02T12:00:00Z",
          split_type: "equal",
          is_fixed_cost: false,
          notes: "",
          version: 1,
          status: "active",
          eligibility_override_reason: null,
          created_by: U1,
          voided_at: null,
          created_at: "2026-12-02T12:00:00Z",
        },
      ],
      expense_splits: [
        {
          id: "sp-1",
          expense_id: "exp-match",
          trip_id: TRIP_ID,
          user_id: U2,
          share_minor: 2500,
          is_admin_override: false,
        },
      ],
    };

    mockGetUser.mockResolvedValue({ data: { user: { id: U1 } }, error: null });
    mockMaybeSingle
      .mockResolvedValueOnce({ data: { role: "admin", status: "active" }, error: null })
      .mockResolvedValueOnce({
        data: {
          id: TRIP_ID,
          name: "Filter Trip",
          base_currency: "INR",
          start_date: "2026-12-01",
          end_date: "2026-12-10",
          status: "active",
        },
        error: null,
      });

    const result = await getTripExpensesWorkspaceService(TRIP_ID, { participantId: U2 });
    expect(result.expenses).toHaveLength(1);

    const expensesSelect = recordedSelects.find(
      (s) => s.table === "expenses" && s.columns.includes("expense_splits!inner(user_id)")
    );
    expect(expensesSelect).toBeDefined();
    expect(expensesSelect?.eqCalls).toContainEqual(["expense_splits.user_id", U2]);
    // Ensure zero `.in("id", ...)` calls on expenses
    expect(expensesSelect?.inCalls.some(([col]) => col === "id")).toBe(false);
  });
});

describe("Post-Optimization Audit: Keyset Pagination (fetchAllByKeyset)", () => {
  it("retrieves 0, 999, 1000, 1001, and 5000 rows without omission across keyset boundaries", async () => {
    for (const total of [0, 999, 1000, 1001, 5000]) {
      const source = Array.from({ length: total }, (_, idx) => ({
        id: `row-${String(idx).padStart(5, "0")}`,
        val: idx,
      }));
      let calls = 0;
      const rows = await fetchAllByKeyset(
        async (afterId, limit) => {
          calls += 1;
          const filtered = afterId ? source.filter((r) => r.id > afterId) : source;
          return { data: filtered.slice(0, limit), error: null };
        },
        { pageSize: 1000 }
      );
      expect(rows).toHaveLength(total);
      expect(rows[0]?.val).toBe(total > 0 ? 0 : undefined);
      expect(rows[total - 1]?.val).toBe(total > 0 ? total - 1 : undefined);
      expect(calls).toBe(Math.floor(total / 1000) + 1);
    }
  });

  it("never skips or duplicates rows when concurrent inserts arrive before afterId", async () => {
    const dataset = [
      { id: "id-002", val: 2 },
      { id: "id-003", val: 3 },
      { id: "id-004", val: 4 },
      { id: "id-005", val: 5 },
    ];
    let page = 0;
    const rows = await fetchAllByKeyset(
      async (afterId, limit) => {
        page += 1;
        if (page === 2) {
          // Concurrent insert with id < afterId ("id-003") does not shift subsequent pages
          dataset.unshift({ id: "id-001", val: 1 });
        }
        const filtered = afterId ? dataset.filter((r) => r.id > afterId) : dataset;
        return { data: filtered.slice(0, limit), error: null };
      },
      { pageSize: 2 }
    );

    expect(rows.map((r) => r.id)).toEqual(["id-002", "id-003", "id-004", "id-005"]);
  });

  it("fails closed when a subsequent keyset page errors or cursor stalls", async () => {
    let call = 0;
    await expect(
      fetchAllByKeyset(
        async () => {
          call += 1;
          if (call === 1) {
            return { data: [{ id: "a" }, { id: "b" }], error: null };
          }
          return { data: null, error: { code: "57014", message: "timeout" } };
        },
        { pageSize: 2, errorMessage: "Keyset read failed." }
      )
    ).rejects.toThrow("Keyset read failed.");

    await expect(
      fetchAllByKeyset(async () => ({ data: [{ id: "same" }, { id: "same" }], error: null }), {
        pageSize: 2,
      })
    ).rejects.toThrow(/failed to advance/i);
  });
});
