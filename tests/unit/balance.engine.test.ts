import { describe, expect, it } from "vitest";
import {
  calculateMultiCurrencyTripBalances,
  calculateTripBalances,
  ReconciliationError,
  type BalanceExpenseInput,
  type BalanceMemberInput,
  type BalanceSplitInput,
} from "@/engines/balance.engine";
import { calculateEqualSplit, calculateExactSplit } from "@/engines/expense-split.engine";

const TRIP_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_TRIP = "22222222-2222-4222-8222-222222222222";
const ALEX = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const BEN = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const CHRIS = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const DANA = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

const BASE_MEMBERS: BalanceMemberInput[] = [
  { userId: ALEX, status: "active", periodCount: 1 },
  { userId: BEN, status: "active", periodCount: 1 },
  { userId: CHRIS, status: "active", periodCount: 1 },
];

describe("Stage 06 Balance & Reconciliation Engine", () => {
  it("1 & 3 & 5 & 14 & 15 & 16: one expense, one payer participating in equal split reconciles exactly", () => {
    // Alex pays ₹1,200 (120000 paise) split equally among Alex, Ben, Chris
    const eq = calculateEqualSplit({
      amountMinor: 120000,
      participantIds: [ALEX, BEN, CHRIS],
    });

    const summary = calculateTripBalances({
      tripId: TRIP_ID,
      baseCurrency: "INR",
      members: BASE_MEMBERS,
      expenses: [
        {
          id: "exp-1",
          tripId: TRIP_ID,
          title: "Hotel Stay",
          category: "accommodation",
          amountMinor: 120000,
          currency: "INR",
          paidBy: ALEX,
          expenseDate: "2026-12-01T10:00:00Z",
          splitType: "equal",
          status: "active",
        },
      ],
      splits: eq.allocations.map((a, i) => ({
        id: `sp-${i}`,
        expenseId: "exp-1",
        tripId: TRIP_ID,
        userId: a.userId,
        shareMinor: a.shareMinor,
      })),
    });

    expect(summary.isReconciled).toBe(true);
    expect(summary.sumOfNetBalancesMinor).toBe(0);
    expect(summary.totalSpentMinor).toBe(120000);
    expect(summary.totalPaidMinor).toBe(120000);
    expect(summary.totalAssignedShareMinor).toBe(120000);
    expect(summary.totalOutstandingMinor).toBe(80000);

    const byId = new Map(summary.memberBalances.map((m) => [m.userId, m]));
    expect(byId.get(ALEX)?.netMinor).toBe(80000);
    expect(byId.get(ALEX)?.status).toBe("receives");
    expect(byId.get(BEN)?.netMinor).toBe(-40000);
    expect(byId.get(BEN)?.status).toBe("owes");
    expect(byId.get(CHRIS)?.netMinor).toBe(-40000);
    expect(byId.get(CHRIS)?.status).toBe("owes");
  });

  it("2 & 4 & 6: multiple expenses, different payers, exact split & payer excluded from split", () => {
    const exact1 = calculateExactSplit({
      amountMinor: 100000,
      allocations: [
        { userId: BEN, shareMinor: 60000 },
        { userId: CHRIS, shareMinor: 40000 },
      ],
    });
    const exact2 = calculateExactSplit({
      amountMinor: 50000,
      allocations: [
        { userId: ALEX, shareMinor: 25000 },
        { userId: BEN, shareMinor: 25000 },
      ],
    });

    const summary = calculateTripBalances({
      tripId: TRIP_ID,
      baseCurrency: "INR",
      members: BASE_MEMBERS,
      expenses: [
        {
          id: "exp-1",
          tripId: TRIP_ID,
          title: "Cab booked by Alex for Ben & Chris",
          category: "transport",
          amountMinor: 100000,
          currency: "INR",
          paidBy: ALEX,
          expenseDate: "2026-12-01T12:00:00Z",
          splitType: "exact",
          status: "active",
        },
        {
          id: "exp-2",
          tripId: TRIP_ID,
          title: "Lunch paid by Chris for Alex & Ben",
          category: "food",
          amountMinor: 50000,
          currency: "INR",
          paidBy: CHRIS,
          expenseDate: "2026-12-01T15:00:00Z",
          splitType: "exact",
          status: "active",
        },
      ],
      splits: [
        ...exact1.allocations.map((a, i) => ({
          id: `sp1-${i}`,
          expenseId: "exp-1",
          tripId: TRIP_ID,
          userId: a.userId,
          shareMinor: a.shareMinor,
        })),
        ...exact2.allocations.map((a, i) => ({
          id: `sp2-${i}`,
          expenseId: "exp-2",
          tripId: TRIP_ID,
          userId: a.userId,
          shareMinor: a.shareMinor,
        })),
      ],
    });

    const byId = new Map(summary.memberBalances.map((m) => [m.userId, m]));
    // Alex paid 100000, share 25000 -> +75000
    expect(byId.get(ALEX)?.netMinor).toBe(75000);
    // Ben paid 0, share 85000 -> -85000
    expect(byId.get(BEN)?.netMinor).toBe(-85000);
    // Chris paid 50000, share 40000 -> +10000
    expect(byId.get(CHRIS)?.netMinor).toBe(10000);
    expect(summary.sumOfNetBalancesMinor).toBe(0);
  });

  it("7 & 8 & 12: handles member with no expenses vs settled member vs payer with zero share", () => {
    const summary = calculateTripBalances({
      tripId: TRIP_ID,
      baseCurrency: "INR",
      members: [
        ...BASE_MEMBERS,
        { userId: DANA, status: "active", periodCount: 1 }, // Dana has zero expenses
      ],
      expenses: [
        {
          id: "exp-1",
          tripId: TRIP_ID,
          title: "Snacks paid by Alex for Ben",
          category: "food",
          amountMinor: 50000,
          currency: "INR",
          paidBy: ALEX, // Paid 50000, share 0
          expenseDate: "2026-12-02T10:00:00Z",
          splitType: "exact",
          status: "active",
        },
        {
          id: "exp-2",
          tripId: TRIP_ID,
          title: "Drinks paid by Chris for himself",
          category: "food",
          amountMinor: 30000,
          currency: "INR",
          paidBy: CHRIS, // Paid 30000, share 30000 -> net 0 with activity
          expenseDate: "2026-12-02T11:00:00Z",
          splitType: "equal",
          status: "active",
        },
      ],
      splits: [
        { id: "s1", expenseId: "exp-1", tripId: TRIP_ID, userId: BEN, shareMinor: 50000 },
        { id: "s2", expenseId: "exp-2", tripId: TRIP_ID, userId: CHRIS, shareMinor: 30000 },
      ],
    });

    const byId = new Map(summary.memberBalances.map((m) => [m.userId, m]));
    expect(byId.get(ALEX)?.totalPaidMinor).toBe(50000);
    expect(byId.get(ALEX)?.totalShareMinor).toBe(0);
    expect(byId.get(ALEX)?.netMinor).toBe(50000);

    // Chris is genuinely settled after expenses
    expect(byId.get(CHRIS)?.netMinor).toBe(0);
    expect(byId.get(CHRIS)?.status).toBe("settled");
    expect(byId.get(CHRIS)?.hasActivity).toBe(true);

    // Dana has netMinor 0 purely due to zero activity — flagged distinctly via hasActivity=false
    expect(byId.get(DANA)?.netMinor).toBe(0);
    expect(byId.get(DANA)?.status).toBe("settled");
    expect(byId.get(DANA)?.hasActivity).toBe(false);
    expect(summary.sumOfNetBalancesMinor).toBe(0);
  });

  it("9: strictly excludes voided expenses from totals and member balances", () => {
    const summary = calculateTripBalances({
      tripId: TRIP_ID,
      baseCurrency: "INR",
      members: BASE_MEMBERS,
      expenses: [
        {
          id: "exp-active",
          tripId: TRIP_ID,
          title: "Valid Fuel",
          category: "fuel",
          amountMinor: 60000,
          currency: "INR",
          paidBy: ALEX,
          expenseDate: "2026-12-03T10:00:00Z",
          splitType: "equal",
          status: "active",
        },
        {
          id: "exp-voided",
          tripId: TRIP_ID,
          title: "Cancelled Booking",
          category: "accommodation",
          amountMinor: 900000,
          currency: "INR",
          paidBy: BEN,
          expenseDate: "2026-12-03T11:00:00Z",
          splitType: "equal",
          status: "voided",
        },
      ],
      splits: [
        { id: "sa1", expenseId: "exp-active", tripId: TRIP_ID, userId: ALEX, shareMinor: 30000 },
        { id: "sa2", expenseId: "exp-active", tripId: TRIP_ID, userId: BEN, shareMinor: 30000 },
        { id: "sv1", expenseId: "exp-voided", tripId: TRIP_ID, userId: ALEX, shareMinor: 450000 },
        { id: "sv2", expenseId: "exp-voided", tripId: TRIP_ID, userId: BEN, shareMinor: 450000 },
      ],
    });

    expect(summary.activeExpenseCount).toBe(1);
    expect(summary.excludedVoidedCount).toBe(1);
    expect(summary.totalSpentMinor).toBe(60000);
    const byId = new Map(summary.memberBalances.map((m) => [m.userId, m]));
    expect(byId.get(ALEX)?.netMinor).toBe(30000);
    expect(byId.get(BEN)?.netMinor).toBe(-30000);
  });

  it("10 & 11: supports left members and rejoined members with multiple periods", () => {
    const summary = calculateTripBalances({
      tripId: TRIP_ID,
      baseCurrency: "INR",
      members: [
        { userId: ALEX, status: "active", periodCount: 1 },
        { userId: BEN, status: "left", periodCount: 1 },
        { userId: CHRIS, status: "active", periodCount: 2 },
      ],
      expenses: [
        {
          id: "exp-day1",
          tripId: TRIP_ID,
          title: "Day 1 Dinner (before Ben left)",
          category: "food",
          amountMinor: 90000,
          currency: "INR",
          paidBy: BEN,
          expenseDate: "2026-12-01T19:00:00Z",
          splitType: "equal",
          status: "active",
        },
        {
          id: "exp-day5",
          tripId: TRIP_ID,
          title: "Day 5 Tour (after Chris rejoined)",
          category: "activities",
          amountMinor: 60000,
          currency: "INR",
          paidBy: ALEX,
          expenseDate: "2026-12-05T14:00:00Z",
          splitType: "equal",
          status: "active",
        },
      ],
      splits: [
        { id: "s1", expenseId: "exp-day1", tripId: TRIP_ID, userId: ALEX, shareMinor: 30000 },
        { id: "s2", expenseId: "exp-day1", tripId: TRIP_ID, userId: BEN, shareMinor: 30000 },
        { id: "s3", expenseId: "exp-day1", tripId: TRIP_ID, userId: CHRIS, shareMinor: 30000 },
        { id: "s4", expenseId: "exp-day5", tripId: TRIP_ID, userId: ALEX, shareMinor: 30000 },
        { id: "s5", expenseId: "exp-day5", tripId: TRIP_ID, userId: CHRIS, shareMinor: 30000 },
      ],
    });

    const byId = new Map(summary.memberBalances.map((m) => [m.userId, m]));
    expect(byId.get(BEN)?.membershipStatus).toBe("left");
    expect(byId.get(BEN)?.netMinor).toBe(60000); // paid 90000, share 30000
    expect(byId.get(CHRIS)?.periodCount).toBe(2);
    expect(byId.get(CHRIS)?.netMinor).toBe(-60000); // share 30000 + 30000
    expect(byId.get(ALEX)?.netMinor).toBe(0); // paid 60000, share 60000
    expect(summary.sumOfNetBalancesMinor).toBe(0);
  });

  it("13: preserves exact integer accuracy for large monetary amounts", () => {
    const bigAmount = 100_000_000_01; // ₹1,000,000,000.01 (1000 crore+ paise)
    const eq = calculateEqualSplit({
      amountMinor: bigAmount,
      participantIds: [ALEX, BEN, CHRIS],
    });

    const summary = calculateTripBalances({
      tripId: TRIP_ID,
      baseCurrency: "INR",
      members: BASE_MEMBERS,
      expenses: [
        {
          id: "exp-big",
          tripId: TRIP_ID,
          title: "Private Charter",
          category: "transport",
          amountMinor: bigAmount,
          currency: "INR",
          paidBy: ALEX,
          expenseDate: "2026-12-04T09:00:00Z",
          splitType: "equal",
          status: "active",
        },
      ],
      splits: eq.allocations.map((a, idx) => ({
        id: `big-${idx}`,
        expenseId: "exp-big",
        tripId: TRIP_ID,
        userId: a.userId,
        shareMinor: a.shareMinor,
      })),
    });

    expect(summary.totalSpentMinor).toBe(bigAmount);
    expect(summary.sumOfNetBalancesMinor).toBe(0);
  });

  it("17: throws ReconciliationError when active expense has missing split records or sum mismatch", () => {
    const baseExpense: BalanceExpenseInput = {
      id: "exp-bad",
      tripId: TRIP_ID,
      title: "Unbalanced Expense",
      category: "food",
      amountMinor: 10000,
      currency: "INR",
      paidBy: ALEX,
      expenseDate: "2026-12-01T00:00:00Z",
      splitType: "exact",
      status: "active",
    };

    expect(() =>
      calculateTripBalances({
        tripId: TRIP_ID,
        baseCurrency: "INR",
        members: BASE_MEMBERS,
        expenses: [baseExpense],
        splits: [],
      })
    ).toThrowError(ReconciliationError);

    expect(() =>
      calculateTripBalances({
        tripId: TRIP_ID,
        baseCurrency: "INR",
        members: BASE_MEMBERS,
        expenses: [baseExpense],
        splits: [
          { id: "s1", expenseId: "exp-bad", tripId: TRIP_ID, userId: ALEX, shareMinor: 9999 },
        ],
      })
    ).toThrowError(/does not equal expense amount/i);
  });

  it("18: throws ReconciliationError on duplicate split records", () => {
    const splits: BalanceSplitInput[] = [
      { id: "s1", expenseId: "exp-dup", tripId: TRIP_ID, userId: ALEX, shareMinor: 5000 },
      { id: "s2", expenseId: "exp-dup", tripId: TRIP_ID, userId: ALEX, shareMinor: 5000 },
    ];

    expect(() =>
      calculateTripBalances({
        tripId: TRIP_ID,
        baseCurrency: "INR",
        members: BASE_MEMBERS,
        expenses: [
          {
            id: "exp-dup",
            tripId: TRIP_ID,
            title: "Duplicate split test",
            category: "food",
            amountMinor: 10000,
            currency: "INR",
            paidBy: ALEX,
            expenseDate: "2026-12-01T00:00:00Z",
            splitType: "equal",
            status: "active",
          },
        ],
        splits,
      })
    ).toThrowError(/duplicate split rows/i);
  });

  it("19: throws ReconciliationError on invalid payer or cross-trip/non-member participant", () => {
    expect(() =>
      calculateTripBalances({
        tripId: TRIP_ID,
        baseCurrency: "INR",
        members: BASE_MEMBERS,
        expenses: [
          {
            id: "exp-bad-payer",
            tripId: TRIP_ID,
            title: "Outsider Paid",
            category: "food",
            amountMinor: 5000,
            currency: "INR",
            paidBy: DANA,
            expenseDate: "2026-12-01T00:00:00Z",
            splitType: "equal",
            status: "active",
          },
        ],
        splits: [
          { id: "s1", expenseId: "exp-bad-payer", tripId: TRIP_ID, userId: ALEX, shareMinor: 5000 },
        ],
      })
    ).toThrowError(/not a member/i);

    expect(() =>
      calculateTripBalances({
        tripId: TRIP_ID,
        baseCurrency: "INR",
        members: BASE_MEMBERS,
        expenses: [
          {
            id: "exp-other-trip",
            tripId: OTHER_TRIP,
            title: "Cross-trip leak",
            category: "food",
            amountMinor: 5000,
            currency: "INR",
            paidBy: ALEX,
            expenseDate: "2026-12-01T00:00:00Z",
            splitType: "equal",
            status: "active",
          },
        ],
        splits: [],
      })
    ).toThrowError(/belongs to trip/i);
  });

  it("20: throws CURRENCY_MISMATCH in single-currency trip and isolates currencies in multi-currency helper", () => {
    const mixedExpenses: BalanceExpenseInput[] = [
      {
        id: "exp-inr",
        tripId: TRIP_ID,
        title: "Delhi Cab",
        category: "transport",
        amountMinor: 20000,
        currency: "INR",
        paidBy: ALEX,
        expenseDate: "2026-12-01T10:00:00Z",
        splitType: "equal",
        status: "active",
      },
      {
        id: "exp-usd",
        tripId: TRIP_ID,
        title: "Visa Fee",
        category: "miscellaneous",
        amountMinor: 4000,
        currency: "USD",
        paidBy: BEN,
        expenseDate: "2026-12-01T12:00:00Z",
        splitType: "equal",
        status: "active",
      },
    ];
    const mixedSplits: BalanceSplitInput[] = [
      { id: "s1", expenseId: "exp-inr", tripId: TRIP_ID, userId: ALEX, shareMinor: 10000 },
      { id: "s2", expenseId: "exp-inr", tripId: TRIP_ID, userId: BEN, shareMinor: 10000 },
      { id: "s3", expenseId: "exp-usd", tripId: TRIP_ID, userId: ALEX, shareMinor: 2000 },
      { id: "s4", expenseId: "exp-usd", tripId: TRIP_ID, userId: BEN, shareMinor: 2000 },
    ];

    expect(() =>
      calculateTripBalances({
        tripId: TRIP_ID,
        baseCurrency: "INR",
        members: BASE_MEMBERS,
        expenses: mixedExpenses,
        splits: mixedSplits,
      })
    ).toThrowError(/uses currency USD, expected INR/i);

    const perCurrency = calculateMultiCurrencyTripBalances({
      tripId: TRIP_ID,
      fallbackCurrency: "INR",
      members: BASE_MEMBERS,
      expenses: mixedExpenses,
      splits: mixedSplits,
    });

    expect(Object.keys(perCurrency)).toEqual(["INR", "USD"]);
    expect(perCurrency.INR?.totalSpentMinor).toBe(20000);
    expect(perCurrency.INR?.sumOfNetBalancesMinor).toBe(0);
    expect(perCurrency.USD?.totalSpentMinor).toBe(4000);
    expect(perCurrency.USD?.sumOfNetBalancesMinor).toBe(0);
  });

  it("ignores unconfirmed ('recorded') and 'cancelled' settlements, while tracking counts cleanly", () => {
    const summary = calculateTripBalances({
      tripId: TRIP_ID,
      baseCurrency: "INR",
      members: BASE_MEMBERS,
      expenses: [
        {
          id: "exp-1",
          tripId: TRIP_ID,
          title: "Dinner",
          category: "food",
          amountMinor: 20000,
          currency: "INR",
          paidBy: ALEX,
          expenseDate: "2026-12-01T10:00:00Z",
          splitType: "equal",
          status: "active",
        },
      ],
      splits: [
        { id: "s1", expenseId: "exp-1", tripId: TRIP_ID, userId: ALEX, shareMinor: 10000 },
        { id: "s2", expenseId: "exp-1", tripId: TRIP_ID, userId: BEN, shareMinor: 10000 },
      ],
      settlements: [
        {
          id: "st-unconfirmed",
          tripId: TRIP_ID,
          fromUserId: BEN,
          toUserId: ALEX,
          amountMinor: 10000,
          currency: "INR",
          status: "recorded",
        },
        {
          id: "st-cancelled",
          tripId: TRIP_ID,
          fromUserId: BEN,
          toUserId: ALEX,
          amountMinor: 5000,
          currency: "INR",
          status: "cancelled",
        },
      ],
    });

    const byId = new Map(summary.memberBalances.map((m) => [m.userId, m]));
    expect(summary.unconfirmedSettlementCount).toBe(1);
    expect(summary.cancelledSettlementCount).toBe(1);
    expect(summary.confirmedSettlementCount).toBe(0);
    expect(byId.get(ALEX)?.netMinor).toBe(10000);
    expect(byId.get(BEN)?.netMinor).toBe(-10000);
  });

  it("20: includeBreakdown=false matches full balance totals while omitting itemized breakdown arrays", () => {
    const baseInput = {
      tripId: TRIP_ID,
      baseCurrency: "INR",
      members: BASE_MEMBERS,
      expenses: [
        {
          id: "exp-1",
          tripId: TRIP_ID,
          title: "Hotel",
          category: "accommodation",
          amountMinor: 40000,
          currency: "INR",
          paidBy: ALEX,
          expenseDate: "2026-12-01T10:00:00Z",
          splitType: "equal" as const,
          status: "active" as const,
        },
        {
          id: "exp-2",
          tripId: TRIP_ID,
          title: "Voided Cab",
          category: "transport",
          amountMinor: 10000,
          currency: "INR",
          paidBy: BEN,
          expenseDate: "2026-12-01T12:00:00Z",
          splitType: "equal" as const,
          status: "voided" as const,
        },
      ],
      splits: [
        { id: "s1", expenseId: "exp-1", tripId: TRIP_ID, userId: ALEX, shareMinor: 20000 },
        { id: "s2", expenseId: "exp-1", tripId: TRIP_ID, userId: BEN, shareMinor: 20000 },
        { id: "s3", expenseId: "exp-2", tripId: TRIP_ID, userId: ALEX, shareMinor: 5000 },
        { id: "s4", expenseId: "exp-2", tripId: TRIP_ID, userId: BEN, shareMinor: 5000 },
      ],
      settlements: [
        {
          id: "st-1",
          tripId: TRIP_ID,
          fromUserId: BEN,
          toUserId: ALEX,
          amountMinor: 5000,
          currency: "INR",
          status: "confirmed" as const,
        },
      ],
    };

    const full = calculateTripBalances(baseInput);
    const compact = calculateTripBalances({ ...baseInput, includeBreakdown: false });

    expect(compact.totalSpentMinor).toBe(full.totalSpentMinor);
    expect(compact.activeExpenseCount).toBe(full.activeExpenseCount);
    expect(compact.excludedVoidedCount).toBe(full.excludedVoidedCount);
    expect(compact.isReconciled).toBe(full.isReconciled);
    expect(compact.sumOfNetBalancesMinor).toBe(full.sumOfNetBalancesMinor);

    for (let i = 0; i < full.memberBalances.length; i += 1) {
      const f = full.memberBalances[i]!;
      const c = compact.memberBalances[i]!;
      expect(c.userId).toBe(f.userId);
      expect(c.totalPaidMinor).toBe(f.totalPaidMinor);
      expect(c.totalShareMinor).toBe(f.totalShareMinor);
      expect(c.netMinor).toBe(f.netMinor);
      expect(c.status).toBe(f.status);
      expect(c.hasActivity).toBe(f.hasActivity);
      expect(c.paidExpenses).toEqual([]);
      expect(c.assignedShares).toEqual([]);
    }
  });
});
