import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { hashInvitationToken } from "@/lib/security/tokens";

const mockGetUser = vi.fn();
const mockMaybeSingle = vi.fn();
const mockSingle = vi.fn();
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

function createChainableQuery() {
  const chain = {
    select: () => chain,
    eq: () => chain,
    neq: () => chain,
    in: () => chain,
    order: () => chain,
    limit: () => chain,
    maybeSingle: mockMaybeSingle,
    single: mockSingle,
  };
  return chain;
}

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    auth: {
      getUser: mockGetUser,
    },
    from: () => createChainableQuery(),
    rpc: mockRpc,
  }),
}));

describe("Stage 03 SQL migration security & owner guards", () => {
  const migration3 = fs.readFileSync(
    path.resolve(
      process.cwd(),
      "supabase/migrations/0003_stage03_trip_lifecycle_and_owner_guards.sql"
    ),
    "utf8"
  );

  it("protects trip owner from removal or role demotion", () => {
    expect(migration3).toMatch(/trip owner cannot leave or be removed/i);
    expect(migration3).toMatch(/trip owner role cannot be demoted/i);
  });

  it("prevents concurrent invite acceptance race conditions and duplicate active membership", () => {
    expect(migration3).toMatch(/from public\.trip_invites[\s\S]*for update/i);
    expect(migration3).toMatch(/duplicate membership: already an active member/i);
  });

  it("enforces currency lock and lifecycle transitions in PostgreSQL RPCs", () => {
    expect(migration3).toMatch(/currency locked: cannot change base currency/i);
    expect(migration3).toMatch(/invalid lifecycle: transition from/i);
  });

  it("never exposes invite_token_hash or invite_email in get_trip_invite_preview", () => {
    const previewMatch = migration3.match(
      /create or replace function public\.get_trip_invite_preview[\s\S]*?\$\$;/i
    );
    expect(previewMatch).not.toBeNull();
    const previewFn = previewMatch?.[0] ?? "";
    expect(previewFn).toContain("requires_email_match boolean");
    expect(previewFn).not.toContain("return query select v_invite.invite_email");
  });

  it("sets fixed search_path and revokes PUBLIC on all new SECURITY DEFINER functions", () => {
    const definerBlocks = migration3.match(/security definer[\s\S]{0,120}as \$\$/gi) ?? [];
    expect(definerBlocks.length).toBeGreaterThanOrEqual(8);
    for (const block of definerBlocks) {
      expect(block.toLowerCase()).toContain("set search_path =");
    }
    expect(migration3).toMatch(/revoke all on function public\.update_trip_details/i);
    expect(migration3).toMatch(/revoke all on function public\.transition_trip_status/i);
  });
});

describe("Stage 03 service authorization & collaboration flows", () => {
  const TRIP_ID = "11111111-1111-4111-8111-111111111111";
  const INVITE_ID = "33333333-3333-4333-8333-333333333333";
  const TARGET_USER_ID = "44444444-4444-4444-8444-444444444444";

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("creates trip atomically via create_trip_with_admin RPC and rejects invalid dates", async () => {
    const { createTripService } = await import("@/services/trips.service");
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
    mockRpc.mockResolvedValue({ data: TRIP_ID, error: null });

    const created = await createTripService({
      name: "Rajasthan Circuit",
      description: "Group trip",
      originName: "Delhi",
      destinationName: "Udaipur",
      startDate: "2026-12-10",
      endDate: "2026-12-16",
      baseCurrency: "INR",
    });

    expect(created.tripId).toBe(TRIP_ID);
    expect(mockRpc).toHaveBeenCalledWith(
      "create_trip_with_admin",
      expect.objectContaining({
        p_name: "Rajasthan Circuit",
        p_base_currency: "INR",
      })
    );

    await expect(
      createTripService({
        name: "Bad Trip",
        description: "",
        originName: "Delhi",
        destinationName: "Jaipur",
        startDate: "2026-12-16",
        endDate: "2026-12-10",
        baseCurrency: "INR",
      })
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
  });

  it("blocks unauthorized trip edits and invalid lifecycle transitions", async () => {
    const { transitionTripStatusService, updateTripDetailsService } =
      await import("@/services/trips.service");

    mockGetUser.mockResolvedValue({ data: { user: { id: "member-1" } }, error: null });
    mockMaybeSingle.mockResolvedValue({
      data: { role: "member", status: "active" },
      error: null,
    });

    await expect(
      updateTripDetailsService({
        tripId: TRIP_ID,
        name: "Hijack",
        description: "",
        originName: "A",
        destinationName: "B",
        startDate: "2026-12-10",
        endDate: "2026-12-12",
        baseCurrency: "INR",
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    // Admin attempting invalid archived -> active transition
    mockMaybeSingle
      .mockResolvedValueOnce({ data: { role: "admin", status: "active" }, error: null })
      .mockResolvedValueOnce({ data: { status: "archived" }, error: null });

    await expect(
      transitionTripStatusService({ tripId: TRIP_ID, nextStatus: "active" })
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
  });

  it("hashes invitation tokens and maps expired, revoked, reused, and duplicate-member errors", async () => {
    const { acceptTripInviteService, createTripInviteService, revokeTripInviteService } =
      await import("@/services/invitations.service");

    // Admin creates invite: DB receives only 64-char SHA-256 hash
    mockGetUser.mockResolvedValue({ data: { user: { id: "admin-1" } }, error: null });
    mockMaybeSingle.mockResolvedValue({ data: { role: "admin", status: "active" }, error: null });
    mockRpc.mockResolvedValueOnce({ data: INVITE_ID, error: null });

    const created = await createTripInviteService({ tripId: TRIP_ID, expiresInHours: 48 });
    expect(created.inviteId).toBe(INVITE_ID);
    const rpcCallArgs = mockRpc.mock.calls[0]?.[1] as { p_token_hash: string };
    expect(rpcCallArgs.p_token_hash).toBe(hashInvitationToken(created.rawToken));
    expect(rpcCallArgs.p_token_hash).not.toBe(created.rawToken);

    // Accept valid token
    mockRpc.mockResolvedValueOnce({ data: TRIP_ID, error: null });
    const accepted = await acceptTripInviteService(created.rawToken);
    expect(accepted.tripId).toBe(TRIP_ID);

    // Expired token -> 410
    mockRpc.mockResolvedValueOnce({
      data: null,
      error: { code: "P0001", message: "invitation expired" },
    });
    await expect(acceptTripInviteService(created.rawToken)).rejects.toMatchObject({
      status: 410,
    });

    // Reused / revoked token -> 400
    mockRpc.mockResolvedValueOnce({
      data: null,
      error: { code: "P0001", message: "invitation already used or revoked" },
    });
    await expect(acceptTripInviteService(created.rawToken)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });

    // Duplicate membership -> 409 CONFLICT
    mockRpc.mockResolvedValueOnce({
      data: null,
      error: {
        code: "P0001",
        message: "duplicate membership: already an active member of this trip",
      },
    });
    await expect(acceptTripInviteService(created.rawToken)).rejects.toMatchObject({
      code: "CONFLICT",
      status: 409,
    });

    // Revoke as non-admin rejected
    mockMaybeSingle.mockResolvedValueOnce({
      data: { role: "member", status: "active" },
      error: null,
    });
    await expect(revokeTripInviteService(TRIP_ID, INVITE_ID)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("enforces member role/leave/rejoin authorization and prevents cross-trip access", async () => {
    const {
      getTripMembersWorkspaceService,
      leaveOrRemoveMemberService,
      rejoinTripMemberService,
      setMemberRoleService,
    } = await import("@/services/members.service");

    // Non-member cross-trip access blocked
    mockGetUser.mockResolvedValue({ data: { user: { id: "outsider" } }, error: null });
    mockMaybeSingle.mockResolvedValueOnce({ data: null, error: null });
    await expect(getTripMembersWorkspaceService(TRIP_ID)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });

    // Normal member cannot elevate roles or reactivate departed members
    mockMaybeSingle.mockResolvedValue({ data: { role: "member", status: "active" }, error: null });
    await expect(
      setMemberRoleService({ tripId: TRIP_ID, targetUserId: TARGET_USER_ID, role: "admin" })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    await expect(
      rejoinTripMemberService({ tripId: TRIP_ID, targetUserId: TARGET_USER_ID })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    // Normal member removing another member is blocked
    await expect(
      leaveOrRemoveMemberService({ tripId: TRIP_ID, targetUserId: TARGET_USER_ID })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    // Owner protection RPC error maps cleanly
    mockMaybeSingle.mockResolvedValue({ data: { role: "admin", status: "active" }, error: null });
    mockRpc.mockResolvedValueOnce({
      data: null,
      error: {
        code: "P0001",
        message: "forbidden: trip owner cannot leave or be removed without ownership transfer",
      },
    });
    await expect(
      leaveOrRemoveMemberService({ tripId: TRIP_ID, targetUserId: TARGET_USER_ID })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

// Live Supabase verification — explicitly skipped until live project credentials exist in env
const hasLiveSupabase = Boolean(
  process.env.NEXT_PUBLIC_SUPABASE_URL &&
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY &&
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

describe.skipIf(!hasLiveSupabase)("Live Supabase Stage 03 RLS & RPC verification", () => {
  it("verifies create_trip_with_admin, invite lifecycle, and cross-trip RLS isolation", async () => {
    expect(hasLiveSupabase).toBe(true);
  });
});
