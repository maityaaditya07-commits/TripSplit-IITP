import { describe, expect, it } from "vitest";
import {
  deriveExpectedLegPairs,
  moveStopInOrder,
  reconcileLegsForOrder,
  validateStopDatesWithinTrip,
  type LegConnection,
} from "@/engines/itinerary.engine";
import { insertStopSchema, reorderStopsSchema, updateLegSchema } from "@/lib/validations/itinerary";
import { SchematicRoutingProvider } from "@/services/routing.provider";

const TRIP_ID = "11111111-1111-4111-8111-111111111111";
const LEG_ID = "22222222-2222-4222-8222-222222222222";
const STOP_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const STOP_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const STOP_C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const STOP_D = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

describe("Itinerary Zod validation (stops, coordinates, dates, legs)", () => {
  it("validates valid stop fields, coordinates, and timestamps", () => {
    const parsed = insertStopSchema.parse({
      tripId: TRIP_ID,
      name: "  Jaipur  ",
      address: "Pink City, Rajasthan",
      latitude: 26.9124,
      longitude: 75.7873,
      arrivalAt: "2026-12-10T10:00:00Z",
      departureAt: "2026-12-12T08:00:00Z",
      stayDurationMinutes: 2760,
      notes: "Check-in at hotel",
    });

    expect(parsed.name).toBe("Jaipur");
    expect(parsed.latitude).toBe(26.9124);
    expect(parsed.longitude).toBe(75.7873);
  });

  it("rejects empty stop names, out-of-range coordinates, half-coordinates, and inverted stop dates", () => {
    expect(
      insertStopSchema.safeParse({
        tripId: TRIP_ID,
        name: "   ",
      }).success
    ).toBe(false);

    expect(
      insertStopSchema.safeParse({
        tripId: TRIP_ID,
        name: "Pole",
        latitude: 95,
        longitude: 75,
      }).success
    ).toBe(false);

    expect(
      insertStopSchema.safeParse({
        tripId: TRIP_ID,
        name: "Half Coord",
        latitude: 26.9,
        longitude: null,
      }).success
    ).toBe(false);

    expect(
      insertStopSchema.safeParse({
        tripId: TRIP_ID,
        name: "Bad Dates",
        arrivalAt: "2026-12-12T12:00:00Z",
        departureAt: "2026-12-10T12:00:00Z",
      }).success
    ).toBe(false);
  });

  it("validates stop dates against trip date window", () => {
    expect(
      validateStopDatesWithinTrip({
        arrivalAt: "2026-12-11T09:00:00Z",
        departureAt: "2026-12-13T18:00:00Z",
        tripStartDate: "2026-12-10",
        tripEndDate: "2026-12-15",
      }).valid
    ).toBe(true);

    expect(
      validateStopDatesWithinTrip({
        arrivalAt: "2026-12-25T09:00:00Z",
        departureAt: null,
        tripStartDate: "2026-12-10",
        tripEndDate: "2026-12-15",
      }).valid
    ).toBe(false);
  });

  it("validates all supported transport modes and rejects invalid reorder lists", () => {
    for (const mode of [
      "car",
      "taxi",
      "bus",
      "train",
      "flight",
      "bike",
      "walking",
      "ferry",
      "other",
    ]) {
      expect(
        updateLegSchema.safeParse({
          tripId: TRIP_ID,
          legId: LEG_ID,
          transportMode: mode,
        }).success
      ).toBe(true);
    }

    expect(
      updateLegSchema.safeParse({
        tripId: TRIP_ID,
        legId: LEG_ID,
        transportMode: "spaceship",
      }).success
    ).toBe(false);

    // Duplicate stop IDs in reorder rejected
    expect(
      reorderStopsSchema.safeParse({
        tripId: TRIP_ID,
        orderedStopIds: [STOP_A, STOP_A],
        expectedVersion: 1,
      }).success
    ).toBe(false);
  });
});

describe("Stop ordering & transport leg reconciliation engine", () => {
  it("derives consecutive pairs and moves stops immutably", () => {
    expect(deriveExpectedLegPairs([STOP_A, STOP_B, STOP_C])).toEqual([
      { fromStopId: STOP_A, toStopId: STOP_B },
      { fromStopId: STOP_B, toStopId: STOP_C },
    ]);

    const original = [STOP_A, STOP_B, STOP_C];
    const moved = moveStopInOrder(original, 2, 0);
    expect(moved).toEqual([STOP_C, STOP_A, STOP_B]);
    expect(original).toEqual([STOP_A, STOP_B, STOP_C]);
  });

  it("reconciles legs on mid-route insertion without keeping stale direct legs", () => {
    // Existing route: A -> C (train) -> D (bus)
    const existingLegs: LegConnection[] = [
      {
        id: "leg-ac",
        fromStopId: STOP_A,
        toStopId: STOP_C,
        transportMode: "train",
        notes: "Express",
      },
      {
        id: "leg-cd",
        fromStopId: STOP_C,
        toStopId: STOP_D,
        transportMode: "bus",
        notes: "Morning",
      },
    ];

    // Insert B between A and C: A -> B -> C -> D
    const afterInsert = reconcileLegsForOrder([STOP_A, STOP_B, STOP_C, STOP_D], existingLegs);
    expect(afterInsert).toEqual([
      { fromStopId: STOP_A, toStopId: STOP_B, transportMode: "car", notes: "" },
      { fromStopId: STOP_B, toStopId: STOP_C, transportMode: "car", notes: "" },
      {
        id: "leg-cd",
        fromStopId: STOP_C,
        toStopId: STOP_D,
        transportMode: "bus",
        notes: "Morning",
      },
    ]);
  });

  it("reconciles legs on deletion and reorder while preserving surviving consecutive pairs", () => {
    const existingLegs: LegConnection[] = [
      {
        id: "leg-ab",
        fromStopId: STOP_A,
        toStopId: STOP_B,
        transportMode: "train",
        notes: "Shatabdi",
      },
      { id: "leg-bc", fromStopId: STOP_B, toStopId: STOP_C, transportMode: "bus" },
      { id: "leg-cd", fromStopId: STOP_C, toStopId: STOP_D, transportMode: "car" },
    ];

    // Remove B: A -> C -> D (C -> D preserved, A -> C synthesized fresh)
    const afterDelete = reconcileLegsForOrder([STOP_A, STOP_C, STOP_D], existingLegs);
    expect(afterDelete).toEqual([
      { fromStopId: STOP_A, toStopId: STOP_C, transportMode: "car", notes: "" },
      { id: "leg-cd", fromStopId: STOP_C, toStopId: STOP_D, transportMode: "car" },
    ]);

    // Reorder [A, B, C, D] -> [C, A, B, D]: only A -> B survives!
    const afterReorder = reconcileLegsForOrder([STOP_C, STOP_A, STOP_B, STOP_D], existingLegs);
    expect(afterReorder).toEqual([
      { fromStopId: STOP_C, toStopId: STOP_A, transportMode: "car", notes: "" },
      {
        id: "leg-ab",
        fromStopId: STOP_A,
        toStopId: STOP_B,
        transportMode: "train",
        notes: "Shatabdi",
      },
      { fromStopId: STOP_B, toStopId: STOP_D, transportMode: "car", notes: "" },
    ]);
  });

  it("never fabricates road distances or durations in the schematic routing provider", async () => {
    const provider = new SchematicRoutingProvider();
    const res = await provider.computeLegRoute({
      from: { latitude: 28.6139, longitude: 77.209 },
      to: { latitude: 26.9124, longitude: 75.7873 },
      mode: "train",
    });
    expect(res.available).toBe(false);
    expect(res.isRealRoadRoute).toBe(false);
    expect(res.distanceMeters).toBeNull();
    expect(res.durationMinutes).toBeNull();
  });
});
