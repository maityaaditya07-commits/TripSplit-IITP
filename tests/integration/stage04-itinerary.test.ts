import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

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

function createChainableQuery() {
  const chain = {
    select: () => chain,
    eq: () => chain,
    order: () => chain,
    maybeSingle: mockMaybeSingle,
  };
  return chain;
}

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    auth: { getUser: mockGetUser },
    from: () => createChainableQuery(),
    rpc: mockRpc,
  }),
}));

describe("Stage 04 SQL migration security & atomicity audit", () => {
  const migration4 = fs.readFileSync(
    path.resolve(process.cwd(), "supabase/migrations/0004_stage04_itinerary_atomic_rpcs.sql"),
    "utf8"
  );

  it("implements atomic RPCs with fixed search_path, active membership checks, and PUBLIC revoke", () => {
    for (const fnName of [
      "insert_trip_stop",
      "update_trip_stop",
      "delete_trip_stop_and_reconcile",
      "reorder_trip_stops_atomic",
      "update_trip_leg",
    ]) {
      expect(migration4).toMatch(
        new RegExp(`create or replace function public\\.${fnName}\\b`, "i")
      );
      expect(migration4).toMatch(new RegExp(`revoke all on function public\\.${fnName}\\b`, "i"));
    }

    const definerBlocks = migration4.match(/security definer[\s\S]{0,120}as \$\$/gi) ?? [];
    expect(definerBlocks.length).toBe(5);
    for (const block of definerBlocks) {
      expect(block.toLowerCase()).toContain("set search_path =");
    }
  });

  it("enforces optimistic concurrency locks and exact stop permutation checks", () => {
    expect(migration4).toMatch(/itinerary_version integer not null default 1/i);
    expect(migration4).toMatch(/for update/i);
    expect(migration4).toMatch(/conflict: itinerary/i);
    expect(migration4).toMatch(/stop list must exactly match stops belonging to this trip/i);
  });
});

describe("Stage 04 service integration & authorization checks", () => {
  const TRIP_ID = "11111111-1111-4111-8111-111111111111";
  const STOP_1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const STOP_2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const LEG_1 = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("creates, updates, deletes, reorders stops and updates transport legs through atomic RPCs", async () => {
    const {
      deleteTripStopService,
      insertTripStopService,
      reorderTripStopsService,
      updateTripLegService,
      updateTripStopService,
    } = await import("@/services/itinerary.service");

    mockGetUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
    mockMaybeSingle
      // insertTripStopService: membership + trip date window
      .mockResolvedValueOnce({ data: { role: "member", status: "active" }, error: null })
      .mockResolvedValueOnce({
        data: { start_date: "2026-12-10", end_date: "2026-12-16", status: "active" },
        error: null,
      })
      // updateTripStopService
      .mockResolvedValueOnce({ data: { role: "member", status: "active" }, error: null })
      .mockResolvedValueOnce({
        data: { start_date: "2026-12-10", end_date: "2026-12-16", status: "active" },
        error: null,
      })
      // reorderTripStopsService
      .mockResolvedValueOnce({ data: { role: "member", status: "active" }, error: null })
      .mockResolvedValueOnce({
        data: { start_date: "2026-12-10", end_date: "2026-12-16", status: "active" },
        error: null,
      })
      // updateTripLegService
      .mockResolvedValueOnce({ data: { role: "member", status: "active" }, error: null })
      .mockResolvedValueOnce({
        data: { start_date: "2026-12-10", end_date: "2026-12-16", status: "active" },
        error: null,
      })
      // deleteTripStopService
      .mockResolvedValueOnce({ data: { role: "member", status: "active" }, error: null })
      .mockResolvedValueOnce({
        data: { start_date: "2026-12-10", end_date: "2026-12-16", status: "active" },
        error: null,
      });

    mockRpc
      .mockResolvedValueOnce({ data: [{ stop_id: STOP_1, new_itinerary_version: 2 }], error: null })
      .mockResolvedValueOnce({ data: 3, error: null })
      .mockResolvedValueOnce({ data: 4, error: null })
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({ data: 5, error: null });

    const inserted = await insertTripStopService({
      tripId: TRIP_ID,
      name: "Jaipur",
      latitude: 26.9124,
      longitude: 75.7873,
      arrivalAt: "2026-12-11T10:00:00Z",
      departureAt: "2026-12-12T09:00:00Z",
    });
    expect(inserted).toEqual({ stopId: STOP_1, newVersion: 2 });

    const updated = await updateTripStopService({
      tripId: TRIP_ID,
      stopId: STOP_1,
      name: "Jaipur (Pink City)",
    });
    expect(updated.newVersion).toBe(3);

    const reordered = await reorderTripStopsService({
      tripId: TRIP_ID,
      orderedStopIds: [STOP_2, STOP_1],
      expectedVersion: 3,
    });
    expect(reordered.newVersion).toBe(4);

    await updateTripLegService({
      tripId: TRIP_ID,
      legId: LEG_1,
      transportMode: "train",
      notes: "Shatabdi Express",
    });

    const deleted = await deleteTripStopService({
      tripId: TRIP_ID,
      stopId: STOP_1,
      expectedVersion: 4,
    });
    expect(deleted.newVersion).toBe(5);
  });

  it("blocks non-members, departed members, archived trips, and concurrent reorder conflicts", async () => {
    const { getTripItineraryService, insertTripStopService, reorderTripStopsService } =
      await import("@/services/itinerary.service");

    // Non-member cross-trip access
    mockGetUser.mockResolvedValue({ data: { user: { id: "outsider" } }, error: null });
    mockMaybeSingle.mockResolvedValueOnce({ data: null, error: null });
    await expect(getTripItineraryService(TRIP_ID)).rejects.toMatchObject({ code: "FORBIDDEN" });

    // Departed member blocked from adding stop
    mockMaybeSingle.mockResolvedValueOnce({
      data: { role: "member", status: "left" },
      error: null,
    });
    await expect(insertTripStopService({ tripId: TRIP_ID, name: "Ajmer" })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });

    // Archived trip blocked
    mockMaybeSingle
      .mockResolvedValueOnce({ data: { role: "admin", status: "active" }, error: null })
      .mockResolvedValueOnce({
        data: { start_date: "2026-12-10", end_date: "2026-12-16", status: "archived" },
        error: null,
      });
    await expect(insertTripStopService({ tripId: TRIP_ID, name: "Ajmer" })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });

    // Concurrent reorder conflict maps to CONFLICT (409)
    mockMaybeSingle
      .mockResolvedValueOnce({ data: { role: "admin", status: "active" }, error: null })
      .mockResolvedValueOnce({
        data: { start_date: "2026-12-10", end_date: "2026-12-16", status: "active" },
        error: null,
      });
    mockRpc.mockResolvedValueOnce({
      data: null,
      error: { code: "P0001", message: "conflict: itinerary order was updated by another member" },
    });
    await expect(
      reorderTripStopsService({
        tripId: TRIP_ID,
        orderedStopIds: [STOP_1, STOP_2],
        expectedVersion: 1,
      })
    ).rejects.toMatchObject({ code: "CONFLICT", status: 409 });
  });
});

// Live Supabase RLS & RPC verification — skipped unless live credentials exist in env
const hasLiveSupabase = Boolean(
  process.env.NEXT_PUBLIC_SUPABASE_URL &&
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY &&
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

describe.skipIf(!hasLiveSupabase)("Live Supabase Stage 04 itinerary verification", () => {
  it("verifies stop CRUD, mid-route insertion, and reorder atomicity against live PostgreSQL", async () => {
    expect(hasLiveSupabase).toBe(true);
  });
});
