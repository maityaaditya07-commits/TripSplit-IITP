import { afterEach, describe, expect, it, vi } from "vitest";
import { ZodError, z } from "zod";
import { calculateTripAnalytics } from "@/engines/analytics.engine";
import { calculateTripBalances } from "@/engines/balance.engine";
import { buildTripFinancialCsvReport } from "@/engines/csv-export.engine";
import { simplifyDebts } from "@/engines/debt-simplification.engine";
import { calculateExpenseSplit } from "@/engines/expense-split.engine";
import {
  isUserEligibleInPeriods,
  type MembershipPeriodRecord,
} from "@/engines/membership-eligibility";
import { minorToEditableMajorString, parseMajorAmountToMinor } from "@/engines/money";
import {
  assertSettlementTransitionPolicy,
  validateSettlementCreationPolicy,
} from "@/engines/settlement.engine";
import { mapDatabaseError } from "@/lib/errors/db-error";
import { transferTripOwnershipSchema } from "@/lib/validations/members";
import { NominatimGeocodingProvider } from "@/services/geocoding.provider";
import { SchematicRoutingProvider } from "@/services/routing.provider";

describe("Stage 09 Ownership Transfer Validation & Centralized Error Mapping", () => {
  const TRIP_ID = "11111111-1111-4111-8111-111111111111";
  const USER_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

  it("validates ownership transfer parameters strictly", () => {
    expect(
      transferTripOwnershipSchema.safeParse({ tripId: TRIP_ID, newOwnerId: USER_ID }).success
    ).toBe(true);
    expect(
      transferTripOwnershipSchema.safeParse({ tripId: "bad-id", newOwnerId: USER_ID }).success
    ).toBe(false);
  });

  it("maps ZodError cleanly to 400 VALIDATION_ERROR instead of 500", () => {
    const schema = z.object({ count: z.number().int().positive("Count must be positive.") });
    let caught: unknown;
    try {
      schema.parse({ count: -1 });
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(ZodError);
    const mapped = mapDatabaseError(caught, "Fallback");
    expect(mapped.status).toBe(400);
    expect(mapped.code).toBe("VALIDATION_ERROR");
    expect(mapped.message).toBe("Count must be positive.");
  });

  it("maps ownership transfer RPC domain errors safely without leaking internals", () => {
    const unauthorized = mapDatabaseError({
      code: "P0001",
      message: "forbidden: only the current trip owner may transfer ownership",
    });
    expect(unauthorized.status).toBe(403);
    expect(unauthorized.message).toContain("current trip owner");

    const badTarget = mapDatabaseError({
      code: "P0001",
      message: "invalid: new owner must be an active member of this trip",
    });
    expect(badTarget.status).toBe(400);
    expect(badTarget.message).toContain("active member");
  });
});

describe("Stage 09 Geocoding & Routing Provider Hardening (ISSUE-004 & ISSUE-005)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("enforces Nominatim TTL caching, 1 req/sec throttle, OSM attribution, and production warning", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        new Response(
          JSON.stringify([
            { display_name: "Jaipur, Rajasthan, India", lat: "26.912434", lon: "75.787271" },
          ]),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );
    vi.stubGlobal("fetch", fetchMock);

    const provider = new NominatimGeocodingProvider();
    expect(provider.isProductionSuitable).toBe(false);
    expect(provider.attribution).toContain("OpenStreetMap");

    const first = await provider.searchPlace("Jaipur");
    expect(first.ok).toBe(true);
    expect(first.cached).toBe(false);
    expect(first.candidates[0]?.attribution).toContain("OpenStreetMap");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Identical normalized query serves from TTL cache without hitting Nominatim again
    const cachedHit = await provider.searchPlace("  jaipur  ");
    expect(cachedHit.ok).toBe(true);
    expect(cachedHit.cached).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Immediate different query inside 1.1s throttle window is blocked client-side politely
    const throttled = await provider.searchPlace("Udaipur");
    expect(throttled.ok).toBe(false);
    expect(throttled.error).toMatch(/rate limit/i);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("confirms SchematicRoutingProvider never fabricates road distances or durations", async () => {
    const router = new SchematicRoutingProvider();
    expect(router.isProductionRoadRouting).toBe(false);
    expect(router.requiredConfiguration).toBeTruthy();

    const leg = await router.computeLegRoute({
      from: { latitude: 28.6139, longitude: 77.209 },
      to: { latitude: 26.9124, longitude: 75.7873 },
      mode: "car",
    });

    expect(leg.isRealRoadRoute).toBe(false);
    expect(leg.available).toBe(false);
    expect(leg.distanceMeters).toBeNull();
    expect(leg.durationMinutes).toBeNull();
    expect(leg.geometryCoordinates).toHaveLength(2);
  });
});

describe("Stage 09 Cross-Engine Financial Regression Pipeline", () => {
  const TRIP_ID = "11111111-1111-4111-8111-111111111111";
  const AMAN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"; // Owner
  const RIYA = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"; // Active throughout
  const NEHA = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"; // Late joiner -> left -> rejoined
  const KABIR = "dddddddd-dddd-4ddd-8ddd-dddddddddddd"; // Inactive member (0 expenses)

  it("reconciles money parsing -> eligibility -> splits -> balances -> debt simplification -> settlements -> analytics -> CSV consistently", () => {
    const periods: MembershipPeriodRecord[] = [
      { tripId: TRIP_ID, userId: AMAN, joinedAt: "2026-12-01T00:00:00Z", leftAt: null },
      { tripId: TRIP_ID, userId: RIYA, joinedAt: "2026-12-01T00:00:00Z", leftAt: null },
      {
        tripId: TRIP_ID,
        userId: NEHA,
        joinedAt: "2026-12-03T00:00:00Z",
        leftAt: "2026-12-05T12:00:00Z",
      },
      { tripId: TRIP_ID, userId: NEHA, joinedAt: "2026-12-07T00:00:00Z", leftAt: null },
      { tripId: TRIP_ID, userId: KABIR, joinedAt: "2026-12-01T00:00:00Z", leftAt: null },
    ];

    // Expense 1 on Day 1: ₹1,000.00 paid by Aman, eligible = Aman & Riya (Neha had NOT joined)
    const exp1Amount = parseMajorAmountToMinor("1,000.00", "INR");
    if (!exp1Amount.ok) throw new Error("Parse failed");
    expect(isUserEligibleInPeriods(periods, TRIP_ID, NEHA, "2026-12-01T18:00:00Z")).toBe(false);
    const split1 = calculateExpenseSplit({
      splitType: "equal",
      amountMinor: exp1Amount.amountMinor,
      participantIds: [AMAN, RIYA],
    });

    // Expense 2 on Day 4: ₹1,200.01 paid by Riya across Aman, Riya, Neha (odd paisa remainder check)
    const exp2Amount = parseMajorAmountToMinor("1200.01", "INR");
    if (!exp2Amount.ok) throw new Error("Parse failed");
    expect(isUserEligibleInPeriods(periods, TRIP_ID, NEHA, "2026-12-04T10:00:00Z")).toBe(true);
    const split2 = calculateExpenseSplit({
      splitType: "equal",
      amountMinor: exp2Amount.amountMinor,
      participantIds: [AMAN, RIYA, NEHA],
    });
    expect(split2.remainderUnitsDistributed).toBe(1);

    // Expense 3 on Day 6: ₹500.00 paid by Aman while Neha was away -> legacy 'stay' category
    expect(isUserEligibleInPeriods(periods, TRIP_ID, NEHA, "2026-12-06T12:00:00Z")).toBe(false);

    // Voided Expense 4 on Day 7: ₹9,000.00 voided (must never affect totals)
    const members = [
      { userId: AMAN, status: "active" as const, periodCount: 1 },
      { userId: RIYA, status: "active" as const, periodCount: 1 },
      { userId: NEHA, status: "active" as const, periodCount: 2 },
      { userId: KABIR, status: "active" as const, periodCount: 1 },
    ];
    const expenses = [
      {
        id: "exp-1",
        tripId: TRIP_ID,
        title: "Day 1 Stay",
        category: "stay",
        amountMinor: exp1Amount.amountMinor,
        currency: "INR",
        paidBy: AMAN,
        expenseDate: "2026-12-01T18:00:00Z",
        splitType: "equal" as const,
        status: "active" as const,
      },
      {
        id: "exp-2",
        tripId: TRIP_ID,
        title: "Day 4 Safari",
        category: "activities",
        amountMinor: exp2Amount.amountMinor,
        currency: "INR",
        paidBy: RIYA,
        expenseDate: "2026-12-04T10:00:00Z",
        splitType: "equal" as const,
        status: "active" as const,
      },
      {
        id: "exp-3",
        tripId: TRIP_ID,
        title: "Day 6 Taxi",
        category: "transport",
        amountMinor: 50000,
        currency: "INR",
        paidBy: AMAN,
        expenseDate: "2026-12-06T12:00:00Z",
        splitType: "exact" as const,
        status: "active" as const,
      },
      {
        id: "exp-4-void",
        tripId: TRIP_ID,
        title: "Voided Hotel",
        category: "accommodation",
        amountMinor: 900000,
        currency: "INR",
        paidBy: RIYA,
        expenseDate: "2026-12-07T10:00:00Z",
        splitType: "equal" as const,
        status: "voided" as const,
      },
    ];
    const splits = [
      ...split1.allocations.map((a, i) => ({
        id: `s1-${i}`,
        expenseId: "exp-1",
        tripId: TRIP_ID,
        userId: a.userId,
        shareMinor: a.shareMinor,
      })),
      ...split2.allocations.map((a, i) => ({
        id: `s2-${i}`,
        expenseId: "exp-2",
        tripId: TRIP_ID,
        userId: a.userId,
        shareMinor: a.shareMinor,
      })),
      { id: "s3-0", expenseId: "exp-3", tripId: TRIP_ID, userId: AMAN, shareMinor: 25000 },
      { id: "s3-1", expenseId: "exp-3", tripId: TRIP_ID, userId: RIYA, shareMinor: 25000 },
      { id: "sv-0", expenseId: "exp-4-void", tripId: TRIP_ID, userId: AMAN, shareMinor: 900000 },
    ];

    // Pre-settlement balances & simplified repayment suggestions
    const preSettlementBal = calculateTripBalances({
      tripId: TRIP_ID,
      baseCurrency: "INR",
      members,
      expenses,
      splits,
      settlements: [],
    });
    expect(preSettlementBal.totalSpentMinor).toBe(270001);
    expect(preSettlementBal.sumOfNetBalancesMinor).toBe(0);

    const kPre = preSettlementBal.memberBalances.find((m) => m.userId === KABIR);
    expect(kPre?.hasActivity).toBe(false);
    expect(kPre?.netMinor).toBe(0);

    // Neha's debt is 40000 paise (₹400.00) from exp-2
    const nPre = preSettlementBal.memberBalances.find((m) => m.userId === NEHA);
    expect(nPre?.netMinor).toBe(-40000);

    const suggestions = simplifyDebts(
      preSettlementBal.memberBalances.map((m) => ({ userId: m.userId, netMinor: m.netMinor })),
      "INR"
    );
    expect(suggestions.isFullyReconciled).toBe(true);

    // Neha records partial repayment of ₹250.00 (25000) to Riya, Riya confirms it
    validateSettlementCreationPolicy({
      tripId: TRIP_ID,
      tripStatus: "active",
      tripCurrency: "INR",
      memberIds: new Set([AMAN, RIYA, NEHA, KABIR]),
      fromUserId: NEHA,
      toUserId: RIYA,
      amountMinor: 25000,
      currency: "INR",
    });
    const nextStatus = assertSettlementTransitionPolicy({
      tripId: TRIP_ID,
      tripStatus: "active",
      settlementId: "st-partial",
      settlementTripId: TRIP_ID,
      fromUserId: NEHA,
      toUserId: RIYA,
      recordedBy: NEHA,
      currentStatus: "recorded",
      currentVersion: 1,
      expectedVersion: 1,
      actorId: RIYA,
      action: "confirm",
    });
    expect(nextStatus).toBe("confirmed");

    const settlements = [
      {
        id: "st-partial",
        tripId: TRIP_ID,
        fromUserId: NEHA,
        toUserId: RIYA,
        amountMinor: 25000,
        currency: "INR",
        status: "confirmed" as const,
      },
      {
        id: "st-disputed",
        tripId: TRIP_ID,
        fromUserId: NEHA,
        toUserId: AMAN,
        amountMinor: 5000,
        currency: "INR",
        status: "disputed" as const,
      },
    ];

    const analytics = calculateTripAnalytics({
      tripId: TRIP_ID,
      baseCurrency: "INR",
      tripStartDate: "2026-12-01",
      tripEndDate: "2026-12-08",
      members,
      expenses,
      splits,
      settlements,
    });

    const inr = analytics.reportsByCurrency.INR!;
    // Expenditure stays strictly ₹2,700.01 (voided & settlements excluded from spending!)
    expect(inr.overview.totalExpenditureMinor).toBe(270001);
    expect(inr.balanceSummary.sumOfNetBalancesMinor).toBe(0);
    // Neha owes remaining ₹150.00 after confirmed ₹250.00 payment
    const nPost = inr.balanceSummary.memberBalances.find((m) => m.userId === NEHA);
    expect(nPost?.netMinor).toBe(-15000);

    const csv = buildTripFinancialCsvReport({
      tripId: TRIP_ID,
      tripName: "Hardening Audit Trip",
      originName: "Delhi",
      destinationName: "Jaipur",
      tripStartDate: "2026-12-01",
      tripEndDate: "2026-12-08",
      timeZone: "UTC",
      exportedAtIso: "2026-12-07T15:30:00Z",
      memberNamesById: new Map([
        [AMAN, "Aman"],
        [RIYA, "Riya"],
        [NEHA, "Neha"],
        [KABIR, "Kabir"],
      ]),
      reportsByCurrency: analytics.reportsByCurrency,
      expenses: [],
      settlements: [],
    });

    expect(csv).toContain(minorToEditableMajorString(270001, "INR"));
    expect(csv).toContain("stay");
  });
});
