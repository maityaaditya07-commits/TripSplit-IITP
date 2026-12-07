import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@/lib/errors/db-error";

// Mock Supabase server client & public env to test server-side authorization boundaries
const mockGetUser = vi.fn();
const mockMaybeSingle = vi.fn();
const mockRpc = vi.fn();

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

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    auth: {
      getUser: mockGetUser,
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: mockMaybeSingle,
          }),
        }),
      }),
    }),
    rpc: mockRpc,
  }),
}));

describe("SQL migration & RLS policy audit", () => {
  const schemaSql = fs.readFileSync(
    path.resolve(process.cwd(), "supabase/migrations/0001_initial_schema.sql"),
    "utf8"
  );
  const rlsSql = fs.readFileSync(
    path.resolve(process.cwd(), "supabase/migrations/0002_rls_and_security_functions.sql"),
    "utf8"
  );

  const requiredTables = [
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

  it("defines all 11 required tables and enables RLS on every table", () => {
    for (const table of requiredTables) {
      expect(schemaSql).toMatch(new RegExp(`create table if not exists public\\.${table}\\b`, "i"));
      expect(rlsSql).toMatch(
        new RegExp(`alter table public\\.${table} enable row level security`, "i")
      );
    }
  });

  it("enforces integer minor units (bigint) for financial columns", () => {
    expect(schemaSql).toMatch(/amount_minor bigint not null check \(amount_minor > 0\)/i);
    expect(schemaSql).toMatch(/share_minor bigint not null check \(share_minor >= 0\)/i);
    expect(schemaSql).not.toMatch(/amount_minor\s+(float|double|real|numeric|decimal)/i);
  });

  it("locks down direct client mutations on sensitive tables and sets search_path on SECURITY DEFINER", () => {
    for (const lockedTable of [
      "trip_members",
      "membership_periods",
      "trip_invites",
      "expense_splits",
      "settlements",
      "activity_logs",
    ]) {
      expect(rlsSql).not.toMatch(
        new RegExp(`on public\\.${lockedTable} for (insert|update|delete)`, "i")
      );
    }

    const definerBlocks = rlsSql.match(/security definer[\s\S]{0,120}as \$\$/gi) ?? [];
    expect(definerBlocks.length).toBeGreaterThanOrEqual(10);
    for (const block of definerBlocks) {
      expect(block.toLowerCase()).toContain("set search_path =");
    }
  });
});

describe("Server-side authorization boundaries", () => {
  const TRIP_ID = "11111111-1111-4111-8111-111111111111";

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects unauthenticated callers", async () => {
    const { requireTripMembership } = await import("@/lib/auth/authorization");
    mockGetUser.mockResolvedValue({ data: { user: null }, error: null });

    await expect(requireTripMembership(TRIP_ID)).rejects.toMatchObject({
      code: "UNAUTHENTICATED",
      status: 401,
    });
  });

  it("blocks cross-trip access for non-members", async () => {
    const { requireTripMembership } = await import("@/lib/auth/authorization");
    mockGetUser.mockResolvedValue({
      data: { user: { id: "user-outsider" } },
      error: null,
    });
    mockMaybeSingle.mockResolvedValue({ data: null, error: null });

    await expect(requireTripMembership(TRIP_ID)).rejects.toMatchObject({
      code: "FORBIDDEN",
      status: 403,
    });
  });

  it("blocks ordinary members and departed members from admin-only operations", async () => {
    const { requireTripAdmin, requireTripMembership } = await import("@/lib/auth/authorization");
    const { createTripInviteService } = await import("@/services/invitations.service");

    mockGetUser.mockResolvedValue({
      data: { user: { id: "user-member" } },
      error: null,
    });
    mockMaybeSingle.mockResolvedValue({
      data: { role: "member", status: "active" },
      error: null,
    });

    await expect(requireTripAdmin(TRIP_ID)).rejects.toBeInstanceOf(AppError);
    await expect(createTripInviteService({ tripId: TRIP_ID })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(mockRpc).not.toHaveBeenCalled();

    // Departed member blocked from active-member actions
    mockMaybeSingle.mockResolvedValue({
      data: { role: "admin", status: "left" },
      error: null,
    });
    await expect(requireTripMembership(TRIP_ID, { requireActive: true })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });
});

// Live Supabase RLS test harness — explicitly skipped unless live test credentials exist
const hasLiveSupabase = Boolean(
  process.env.NEXT_PUBLIC_SUPABASE_URL &&
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY &&
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

describe.skipIf(!hasLiveSupabase)("Live Supabase RLS verification", () => {
  it("prevents unauthenticated anon reads on private tables", async () => {
    const { createClient } = await import("@supabase/supabase-js");
    const anon = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!
    );
    const { data } = await anon.from("trips").select("id");
    expect(data ?? []).toEqual([]);
  });
});
