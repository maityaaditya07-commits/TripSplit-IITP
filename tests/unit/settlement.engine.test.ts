import { describe, expect, it } from "vitest";
import {
  calculateTripBalances,
  ReconciliationError,
  type BalanceExpenseInput,
  type BalanceMemberInput,
  type BalanceSettlementInput,
  type BalanceSplitInput,
} from "@/engines/balance.engine";
import { simplifyDebts } from "@/engines/debt-simplification.engine";
import {
  assertSettlementTransitionPolicy,
  SettlementLifecycleError,
  validateSettlementCreationPolicy,
} from "@/engines/settlement.engine";

const TRIP_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_TRIP = "22222222-2222-4222-8222-222222222222";
const ALEX = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const BEN = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const CHRIS = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const OUTSIDER = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

const MEMBERS: BalanceMemberInput[] = [
  { userId: ALEX, status: "active", periodCount: 1 },
  { userId: BEN, status: "active", periodCount: 1 },
  { userId: CHRIS, status: "active", periodCount: 1 },
];

// Baseline: Ben paid ₹2,000 split equally between Alex and Ben -> Ben +₹1,000, Alex -₹1,000
const BASE_EXPENSES: BalanceExpenseInput[] = [
  {
    id: "exp-1",
    tripId: TRIP_ID,
    title: "Jaipur Hotel",
    category: "accommodation",
    amountMinor: 200000,
    currency: "INR",
    paidBy: BEN,
    expenseDate: "2026-12-01T10:00:00Z",
    splitType: "equal",
    status: "active",
  },
];

const BASE_SPLITS: BalanceSplitInput[] = [
  { id: "sp-1", expenseId: "exp-1", tripId: TRIP_ID, userId: ALEX, shareMinor: 100000 },
  { id: "sp-2", expenseId: "exp-1", tripId: TRIP_ID, userId: BEN, shareMinor: 100000 },
];

describe("Stage 07 Settlement Lifecycle & Balance Reconciliation", () => {
  it("1, 3, 4 & 17: recorded, disputed, and cancelled settlements leave balances & expense spend unchanged", () => {
    const settlements: BalanceSettlementInput[] = [
      {
        id: "st-recorded",
        tripId: TRIP_ID,
        fromUserId: ALEX,
        toUserId: BEN,
        amountMinor: 40000,
        currency: "INR",
        status: "recorded",
      },
      {
        id: "st-disputed",
        tripId: TRIP_ID,
        fromUserId: ALEX,
        toUserId: BEN,
        amountMinor: 50000,
        currency: "INR",
        status: "disputed",
      },
      {
        id: "st-cancelled",
        tripId: TRIP_ID,
        fromUserId: ALEX,
        toUserId: BEN,
        amountMinor: 60000,
        currency: "INR",
        status: "cancelled",
      },
    ];

    const summary = calculateTripBalances({
      tripId: TRIP_ID,
      baseCurrency: "INR",
      members: MEMBERS,
      expenses: BASE_EXPENSES,
      splits: BASE_SPLITS,
      settlements,
    });

    expect(summary.totalSpentMinor).toBe(200000);
    expect(summary.totalPaidMinor).toBe(200000);
    expect(summary.totalAssignedShareMinor).toBe(200000);
    expect(summary.activeExpenseCount).toBe(1);
    expect(summary.confirmedSettlementCount).toBe(0);
    expect(summary.unconfirmedSettlementCount).toBe(1);
    expect(summary.disputedSettlementCount).toBe(1);
    expect(summary.cancelledSettlementCount).toBe(1);
    expect(summary.sumOfNetBalancesMinor).toBe(0);

    const byId = new Map(summary.memberBalances.map((m) => [m.userId, m]));
    expect(byId.get(ALEX)?.netMinor).toBe(-100000);
    expect(byId.get(BEN)?.netMinor).toBe(100000);
  });

  it("2, 6 & 16: confirmed partial settlement reconciles balances accurately and keeps zero-sum", () => {
    const confirmedPartial: BalanceSettlementInput = {
      id: "st-part-1",
      tripId: TRIP_ID,
      fromUserId: ALEX,
      toUserId: BEN,
      amountMinor: 40000, // ₹400 of ₹1,000
      currency: "INR",
      status: "confirmed",
    };

    const summary = calculateTripBalances({
      tripId: TRIP_ID,
      baseCurrency: "INR",
      members: MEMBERS,
      expenses: BASE_EXPENSES,
      splits: BASE_SPLITS,
      settlements: [confirmedPartial],
    });

    expect(summary.confirmedSettlementCount).toBe(1);
    expect(summary.totalSpentMinor).toBe(200000); // Settlement never counted as an expense
    expect(summary.sumOfNetBalancesMinor).toBe(0);
    expect(summary.totalOutstandingMinor).toBe(60000);

    const byId = new Map(summary.memberBalances.map((m) => [m.userId, m]));
    expect(byId.get(ALEX)?.expenseNetMinor).toBe(-100000);
    expect(byId.get(ALEX)?.confirmedSettlementPaidMinor).toBe(40000);
    expect(byId.get(ALEX)?.netMinor).toBe(-60000);
    expect(byId.get(BEN)?.confirmedSettlementReceivedMinor).toBe(40000);
    expect(byId.get(BEN)?.netMinor).toBe(60000);

    const nextSuggestions = simplifyDebts(
      summary.memberBalances.map((m) => ({ userId: m.userId, netMinor: m.netMinor })),
      "INR"
    );
    expect(nextSuggestions.transfers).toEqual([
      { fromUserId: ALEX, toUserId: BEN, amountMinor: 60000 },
    ]);
  });

  it("5: confirmed settlement applies exactly once and rejects duplicate settlement IDs", () => {
    const settlement: BalanceSettlementInput = {
      id: "st-dup",
      tripId: TRIP_ID,
      fromUserId: ALEX,
      toUserId: BEN,
      amountMinor: 40000,
      currency: "INR",
      status: "confirmed",
    };

    expect(() =>
      calculateTripBalances({
        tripId: TRIP_ID,
        baseCurrency: "INR",
        members: MEMBERS,
        expenses: BASE_EXPENSES,
        splits: BASE_SPLITS,
        settlements: [settlement, settlement],
      })
    ).toThrowError(ReconciliationError);
  });

  it("7, 8 & 15: handles multiple partial payments, different pairs, and deterministic ordering", () => {
    const multiExpenses: BalanceExpenseInput[] = [
      {
        id: "e1",
        tripId: TRIP_ID,
        title: "Flight",
        category: "transport",
        amountMinor: 300000,
        currency: "INR",
        paidBy: BEN,
        expenseDate: "2026-12-01T10:00:00Z",
        splitType: "equal",
        status: "active",
      },
    ];
    const multiSplits: BalanceSplitInput[] = [
      { id: "ms1", expenseId: "e1", tripId: TRIP_ID, userId: ALEX, shareMinor: 100000 },
      { id: "ms2", expenseId: "e1", tripId: TRIP_ID, userId: BEN, shareMinor: 100000 },
      { id: "ms3", expenseId: "e1", tripId: TRIP_ID, userId: CHRIS, shareMinor: 100000 },
    ];
    const settlements: BalanceSettlementInput[] = [
      {
        id: "s1",
        tripId: TRIP_ID,
        fromUserId: ALEX,
        toUserId: BEN,
        amountMinor: 40000,
        currency: "INR",
        status: "confirmed",
      },
      {
        id: "s2",
        tripId: TRIP_ID,
        fromUserId: ALEX,
        toUserId: BEN,
        amountMinor: 35000,
        currency: "INR",
        status: "confirmed",
      },
      {
        id: "s3",
        tripId: TRIP_ID,
        fromUserId: CHRIS,
        toUserId: BEN,
        amountMinor: 100000,
        currency: "INR",
        status: "confirmed",
      },
    ];

    const forward = calculateTripBalances({
      tripId: TRIP_ID,
      baseCurrency: "INR",
      members: MEMBERS,
      expenses: multiExpenses,
      splits: multiSplits,
      settlements,
    });
    const reversed = calculateTripBalances({
      tripId: TRIP_ID,
      baseCurrency: "INR",
      members: [...MEMBERS].reverse(),
      expenses: multiExpenses,
      splits: [...multiSplits].reverse(),
      settlements: [...settlements].reverse(),
    });

    expect(forward).toEqual(reversed);
    expect(forward.sumOfNetBalancesMinor).toBe(0);

    const byId = new Map(forward.memberBalances.map((m) => [m.userId, m]));
    expect(byId.get(ALEX)?.netMinor).toBe(-25000);
    expect(byId.get(BEN)?.netMinor).toBe(25000);
    expect(byId.get(CHRIS)?.netMinor).toBe(0);
    expect(byId.get(CHRIS)?.status).toBe("settled");
  });

  it("9, 10, 11 & 12: rejects zero/negative/unsafe amounts, currency mismatch, and payer === receiver", () => {
    const memberIds = new Set([ALEX, BEN, CHRIS]);

    expect(() =>
      validateSettlementCreationPolicy({
        tripId: TRIP_ID,
        tripStatus: "active",
        tripCurrency: "INR",
        memberIds,
        fromUserId: ALEX,
        toUserId: BEN,
        amountMinor: 0,
        currency: "INR",
      })
    ).toThrowError(SettlementLifecycleError);

    expect(() =>
      validateSettlementCreationPolicy({
        tripId: TRIP_ID,
        tripStatus: "active",
        tripCurrency: "INR",
        memberIds,
        fromUserId: ALEX,
        toUserId: BEN,
        amountMinor: -500,
        currency: "INR",
      })
    ).toThrowError(/positive integer/i);

    expect(() =>
      validateSettlementCreationPolicy({
        tripId: TRIP_ID,
        tripStatus: "active",
        tripCurrency: "INR",
        memberIds,
        fromUserId: ALEX,
        toUserId: BEN,
        amountMinor: Number.MAX_SAFE_INTEGER + 1,
        currency: "INR",
      })
    ).toThrowError(/positive integer/i);

    expect(() =>
      validateSettlementCreationPolicy({
        tripId: TRIP_ID,
        tripStatus: "active",
        tripCurrency: "INR",
        memberIds,
        fromUserId: ALEX,
        toUserId: BEN,
        amountMinor: 1000,
        currency: "USD",
      })
    ).toThrowError(/must match trip currency/i);

    expect(() =>
      validateSettlementCreationPolicy({
        tripId: TRIP_ID,
        tripStatus: "active",
        tripCurrency: "INR",
        memberIds,
        fromUserId: ALEX,
        toUserId: ALEX,
        amountMinor: 1000,
        currency: "INR",
      })
    ).toThrowError(/same user/i);

    expect(() =>
      validateSettlementCreationPolicy({
        tripId: TRIP_ID,
        tripStatus: "active",
        tripCurrency: "INR",
        memberIds,
        fromUserId: ALEX,
        toUserId: BEN,
        amountMinor: 1000,
        currency: "INR",
        requestedStatus: "confirmed",
      })
    ).toThrowError(/recorded/i);

    expect(() =>
      calculateTripBalances({
        tripId: TRIP_ID,
        baseCurrency: "INR",
        members: MEMBERS,
        expenses: BASE_EXPENSES,
        splits: BASE_SPLITS,
        settlements: [
          {
            id: "bad-amt",
            tripId: TRIP_ID,
            fromUserId: ALEX,
            toUserId: BEN,
            amountMinor: -100,
            currency: "INR",
            status: "recorded",
          },
        ],
      })
    ).toThrowError(ReconciliationError);
  });

  it("13 & 14: enforces valid lifecycle transitions, actor checks, and rejects duplicate confirmation", () => {
    // Valid transitions from recorded
    expect(
      assertSettlementTransitionPolicy({
        tripId: TRIP_ID,
        tripStatus: "active",
        settlementId: "st-1",
        settlementTripId: TRIP_ID,
        fromUserId: ALEX,
        toUserId: BEN,
        recordedBy: ALEX,
        currentStatus: "recorded",
        currentVersion: 1,
        expectedVersion: 1,
        actorId: BEN,
        action: "confirm",
      })
    ).toBe("confirmed");

    // Duplicate confirmation rejected
    expect(() =>
      assertSettlementTransitionPolicy({
        tripId: TRIP_ID,
        tripStatus: "active",
        settlementId: "st-1",
        settlementTripId: TRIP_ID,
        fromUserId: ALEX,
        toUserId: BEN,
        recordedBy: ALEX,
        currentStatus: "confirmed",
        currentVersion: 2,
        actorId: BEN,
        action: "confirm",
      })
    ).toThrowError(/cannot confirm a settlement with status 'confirmed'/i);

    // Confirmed settlement cannot be cancelled
    expect(() =>
      assertSettlementTransitionPolicy({
        tripId: TRIP_ID,
        tripStatus: "active",
        settlementId: "st-1",
        settlementTripId: TRIP_ID,
        fromUserId: ALEX,
        toUserId: BEN,
        recordedBy: ALEX,
        currentStatus: "confirmed",
        currentVersion: 2,
        actorId: ALEX,
        action: "cancel",
      })
    ).toThrowError(/cannot cancel/i);

    // Disputed settlement cannot be silently confirmed or cancelled
    for (const action of ["confirm", "cancel"] as const) {
      expect(() =>
        assertSettlementTransitionPolicy({
          tripId: TRIP_ID,
          tripStatus: "active",
          settlementId: "st-1",
          settlementTripId: TRIP_ID,
          fromUserId: ALEX,
          toUserId: BEN,
          recordedBy: ALEX,
          currentStatus: "disputed",
          currentVersion: 2,
          actorId: action === "confirm" ? BEN : ALEX,
          action,
        })
      ).toThrowError(/disputed/i);
    }

    // Wrong actor checks + cross-trip check + version conflict + short dispute reason
    expect(() =>
      assertSettlementTransitionPolicy({
        tripId: TRIP_ID,
        tripStatus: "active",
        settlementId: "st-1",
        settlementTripId: TRIP_ID,
        fromUserId: ALEX,
        toUserId: BEN,
        recordedBy: ALEX,
        currentStatus: "recorded",
        currentVersion: 1,
        actorId: CHRIS,
        action: "confirm",
      })
    ).toThrowError(/intended receiver/i);

    expect(() =>
      assertSettlementTransitionPolicy({
        tripId: TRIP_ID,
        tripStatus: "active",
        settlementId: "st-1",
        settlementTripId: TRIP_ID,
        fromUserId: ALEX,
        toUserId: BEN,
        recordedBy: ALEX,
        currentStatus: "recorded",
        currentVersion: 1,
        actorId: BEN,
        action: "cancel",
      })
    ).toThrowError(/payer or creator/i);

    expect(() =>
      assertSettlementTransitionPolicy({
        tripId: TRIP_ID,
        tripStatus: "active",
        settlementId: "st-1",
        settlementTripId: OTHER_TRIP,
        fromUserId: ALEX,
        toUserId: BEN,
        recordedBy: ALEX,
        currentStatus: "recorded",
        currentVersion: 1,
        actorId: BEN,
        action: "confirm",
      })
    ).toThrowError(/does not belong/i);

    expect(() =>
      assertSettlementTransitionPolicy({
        tripId: TRIP_ID,
        tripStatus: "active",
        settlementId: "st-1",
        settlementTripId: TRIP_ID,
        fromUserId: ALEX,
        toUserId: BEN,
        recordedBy: ALEX,
        currentStatus: "recorded",
        currentVersion: 2,
        expectedVersion: 1,
        actorId: OUTSIDER,
        action: "confirm",
      })
    ).toThrowError(/modified concurrently/i);
  });
});
