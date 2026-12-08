import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";

const mockGetUser = vi.fn();
const mockMaybeSingle = vi.fn();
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
  }),
}));

describe("Stage 08 Analytics Service & Secure Export Route Integration", () => {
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
        { user_id: BEN, role: "member", status: "active" },
        { user_id: CHRIS, role: "member", status: "left" },
      ],
      membership_periods: [
        { user_id: ALEX, joined_at: "2026-12-01T00:00:00Z" },
        { user_id: BEN, joined_at: "2026-12-01T00:00:00Z" },
        { user_id: CHRIS, joined_at: "2026-12-01T00:00:00Z" },
      ],
      profiles: [
        { id: ALEX, full_name: "Alex Sharma" },
        { id: BEN, full_name: "Ben Roy" },
        { id: CHRIS, full_name: "Chris Patel" },
      ],
      expenses: [
        {
          id: "exp-1",
          trip_id: TRIP_ID,
          title: "=SUM(A1:A2) Hotel",
          description: "3-way split expense",
          category: "accommodation",
          amount_minor: 90000,
          currency: "INR",
          paid_by: ALEX,
          expense_date: "2026-12-01T14:00:00Z",
          split_type: "equal",
          notes: "",
          status: "active",
        },
        {
          id: "exp-void",
          trip_id: TRIP_ID,
          title: "Cancelled Tour",
          description: "",
          category: "activities",
          amount_minor: 50000,
          currency: "INR",
          paid_by: BEN,
          expense_date: "2026-12-02T10:00:00Z",
          split_type: "equal",
          notes: "",
          status: "voided",
        },
      ],
      expense_splits: [
        // 3 splits on exp-1 -> must NEVER triple-count 90000 as 270000!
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
          id: "sp-void",
          expense_id: "exp-void",
          trip_id: TRIP_ID,
          user_id: BEN,
          share_minor: 50000,
          is_admin_override: false,
        },
      ],
      settlements: [
        {
          id: "st-1",
          trip_id: TRIP_ID,
          from_user_id: BEN,
          to_user_id: ALEX,
          amount_minor: 15000,
          currency: "INR",
          status: "confirmed",
          confirmed_at: "2026-12-03T10:00:00Z",
          disputed_at: null,
          cancelled_at: null,
          dispute_reason: null,
          notes: "",
          created_at: "2026-12-03T09:00:00Z",
        },
      ],
    };
  });

  it("loads analytics accurately without join duplication and keeps settlements separate from spend", async () => {
    const { getTripAnalyticsWorkspaceService } = await import("@/services/analytics.service");
    mockGetUser.mockResolvedValue({ data: { user: { id: CHRIS } }, error: null });
    mockMaybeSingle
      .mockResolvedValueOnce({ data: { role: "member", status: "left" }, error: null })
      .mockResolvedValueOnce({
        data: {
          id: TRIP_ID,
          name: "Rajasthan Circuit",
          origin_name: "Delhi",
          destination_name: "Jaipur",
          base_currency: "INR",
          status: "active",
          start_date: "2026-12-01",
          end_date: "2026-12-03",
        },
        error: null,
      });

    const result = await getTripAnalyticsWorkspaceService(TRIP_ID, {});
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("Expected reconciled analytics");

    expect(result.budgetFeatureSupported).toBe(false);
    const inr = result.report.reportsByCurrency.INR!;
    // 90000 counted ONCE despite 3 split rows, excluding 50000 voided & 15000 confirmed settlement
    expect(inr.overview.totalExpenditureMinor).toBe(90000);
    expect(inr.overview.activeExpenseCount).toBe(1);
    expect(inr.settlementSummary.confirmedTotalMinor).toBe(15000);
    expect(inr.balanceSummary.totalOutstandingMinor).toBe(45000);
  });

  it("denies unauthenticated callers and cross-trip non-members cleanly on analytics & CSV export route", async () => {
    const { GET } = await import("@/app/api/trips/[tripId]/analytics/export/route");

    // 1. Unauthenticated request -> 401 with private no-store/noindex headers
    mockGetUser.mockResolvedValue({ data: { user: null }, error: null });
    const unauthReq = new NextRequest(
      `http://localhost:3000/api/trips/${TRIP_ID}/analytics/export`
    );
    const unauthRes = await GET(unauthReq, { params: Promise.resolve({ tripId: TRIP_ID }) });
    expect(unauthRes.status).toBe(401);
    expect(unauthRes.headers.get("Cache-Control")).toContain("no-store");
    expect(unauthRes.headers.get("X-Robots-Tag")).toContain("noindex");

    // 2. Member of Trip A trying to export Trip B -> 403
    mockGetUser.mockResolvedValue({ data: { user: { id: OUTSIDER } }, error: null });
    mockMaybeSingle.mockResolvedValueOnce({ data: null, error: null });
    const crossReq = new NextRequest(
      `http://localhost:3000/api/trips/${OTHER_TRIP}/analytics/export`
    );
    const crossRes = await GET(crossReq, { params: Promise.resolve({ tripId: OTHER_TRIP }) });
    expect(crossRes.status).toBe(403);
    expect(crossRes.headers.get("Cache-Control")).toContain("no-store");
  });

  it("exports formula-safe CSV with attachment & private security headers, and blocks un-reconciled exports", async () => {
    const { GET } = await import("@/app/api/trips/[tripId]/analytics/export/route");
    mockGetUser.mockResolvedValue({ data: { user: { id: ALEX } }, error: null });
    mockMaybeSingle
      .mockResolvedValueOnce({ data: { role: "admin", status: "active" }, error: null })
      .mockResolvedValueOnce({
        data: {
          id: TRIP_ID,
          name: "Rajasthan Circuit",
          origin_name: "Delhi",
          destination_name: "Jaipur",
          base_currency: "INR",
          status: "active",
          start_date: "2026-12-01",
          end_date: "2026-12-03",
        },
        error: null,
      });

    const req = new NextRequest(`http://localhost:3000/api/trips/${TRIP_ID}/analytics/export`);
    const res = await GET(req, { params: Promise.resolve({ tripId: TRIP_ID }) });

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/csv");
    expect(res.headers.get("Content-Disposition")).toMatch(
      /^attachment; filename="tripsplit-rajasthan-circuit-financial-report-/
    );
    expect(res.headers.get("Cache-Control")).toContain("no-store");
    expect(res.headers.get("X-Robots-Tag")).toContain("noindex");

    const body = await res.text();
    expect(body).toContain('"\'=SUM(A1:A2) Hotel"');

    // Corrupted expense missing splits must block CSV export with 409
    mockTableResponses.expense_splits = [];
    mockMaybeSingle
      .mockResolvedValueOnce({ data: { role: "admin", status: "active" }, error: null })
      .mockResolvedValueOnce({
        data: {
          id: TRIP_ID,
          name: "Rajasthan Circuit",
          origin_name: "Delhi",
          destination_name: "Jaipur",
          base_currency: "INR",
          status: "active",
          start_date: "2026-12-01",
          end_date: "2026-12-03",
        },
        error: null,
      });

    const brokenRes = await GET(req, { params: Promise.resolve({ tripId: TRIP_ID }) });
    expect(brokenRes.status).toBe(409);
  });
});

const hasLiveSupabase = Boolean(
  process.env.NEXT_PUBLIC_SUPABASE_URL &&
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY &&
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

describe.skipIf(!hasLiveSupabase)("Stage 08 Live Supabase Analytics & Export Verification", () => {
  it("denies anonymous direct table queries backing analytics & reports", async () => {
    const anon = createClient<Database>(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!
    );
    const { data, error } = await anon.from("expenses").select("id").limit(1);
    expect(error ?? null).toBeNull();
    expect(data ?? []).toEqual([]);
  });
});
