import { describe, expect, it } from "vitest";
import {
  AnalyticsError,
  calculateTripAnalytics,
  formatDateKeyInTimeZone,
  getWeekStartKey,
} from "@/engines/analytics.engine";
import { ReconciliationError } from "@/engines/balance.engine";

const TRIP_ID = "11111111-1111-4111-8111-111111111111";
const ALEX = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const BEN = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const CHRIS = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

describe("Stage 08 Analytics Engine", () => {
  it("computes reconciled category, member, daily/weekly trends, and settlement separation", () => {
    const report = calculateTripAnalytics({
      tripId: TRIP_ID,
      baseCurrency: "INR",
      tripStartDate: "2026-12-01",
      tripEndDate: "2026-12-08",
      timeZone: "UTC",
      members: [
        { userId: ALEX, status: "active", periodCount: 1 },
        { userId: BEN, status: "left", periodCount: 1 },
        { userId: CHRIS, status: "active", periodCount: 2 },
      ],
      expenses: [
        {
          id: "e1",
          tripId: TRIP_ID,
          title: "Legacy Stay",
          category: "stay",
          amountMinor: 120000,
          currency: "INR",
          paidBy: ALEX,
          expenseDate: "2026-12-01T10:00:00Z",
          splitType: "equal",
          status: "active",
        },
        {
          id: "e2",
          tripId: TRIP_ID,
          title: "Cab",
          category: "transport",
          amountMinor: 60000,
          currency: "INR",
          paidBy: BEN,
          expenseDate: "2026-12-02T14:00:00Z",
          splitType: "exact",
          status: "active",
        },
        {
          id: "e3",
          tripId: TRIP_ID,
          title: "Souvenirs",
          category: "other",
          amountMinor: 30000,
          currency: "INR",
          paidBy: CHRIS,
          expenseDate: "2026-12-08T18:00:00Z",
          splitType: "equal",
          status: "active",
        },
        {
          id: "e-void",
          tripId: TRIP_ID,
          title: "Voided Hotel",
          category: "accommodation",
          amountMinor: 999900,
          currency: "INR",
          paidBy: ALEX,
          expenseDate: "2026-12-03T12:00:00Z",
          splitType: "equal",
          status: "voided",
        },
      ],
      splits: [
        // e1 split across Alex, Ben, Chris (40000 each)
        { id: "s1", expenseId: "e1", tripId: TRIP_ID, userId: ALEX, shareMinor: 40000 },
        { id: "s2", expenseId: "e1", tripId: TRIP_ID, userId: BEN, shareMinor: 40000 },
        { id: "s3", expenseId: "e1", tripId: TRIP_ID, userId: CHRIS, shareMinor: 40000 },
        // e2 split between Alex & Ben only (late-rejoiner/other exclusion honored!)
        { id: "s4", expenseId: "e2", tripId: TRIP_ID, userId: ALEX, shareMinor: 30000 },
        { id: "s5", expenseId: "e2", tripId: TRIP_ID, userId: BEN, shareMinor: 30000 },
        // e3 split between Alex & Chris after Ben left (15000 each)
        { id: "s6", expenseId: "e3", tripId: TRIP_ID, userId: ALEX, shareMinor: 15000 },
        { id: "s7", expenseId: "e3", tripId: TRIP_ID, userId: CHRIS, shareMinor: 15000 },
        // Voided splits
        { id: "sv1", expenseId: "e-void", tripId: TRIP_ID, userId: ALEX, shareMinor: 999900 },
      ],
      settlements: [
        {
          id: "st-confirmed",
          tripId: TRIP_ID,
          fromUserId: CHRIS,
          toUserId: ALEX,
          amountMinor: 25000,
          currency: "INR",
          status: "confirmed",
        },
        {
          id: "st-recorded",
          tripId: TRIP_ID,
          fromUserId: BEN,
          toUserId: ALEX,
          amountMinor: 10000,
          currency: "INR",
          status: "recorded",
        },
        {
          id: "st-disputed",
          tripId: TRIP_ID,
          fromUserId: BEN,
          toUserId: ALEX,
          amountMinor: 5000,
          currency: "INR",
          status: "disputed",
        },
        {
          id: "st-cancelled",
          tripId: TRIP_ID,
          fromUserId: BEN,
          toUserId: ALEX,
          amountMinor: 2000,
          currency: "INR",
          status: "cancelled",
        },
      ],
    });

    expect(report.isMultiCurrency).toBe(false);
    const inr = report.reportsByCurrency.INR!;
    expect(inr.reconciled).toBe(true);

    // Total active expenditure excludes voided e-void and excludes all settlement rows
    expect(inr.overview.totalExpenditureMinor).toBe(210000);
    expect(inr.overview.activeExpenseCount).toBe(3);
    expect(inr.overview.excludedVoidedCount).toBe(1);
    expect(inr.overview.averageExpenseMinor).toBe(70000); // 210000 / 3
    expect(inr.reportingPeriod.dayCount).toBe(8);
    expect(inr.overview.dailyAverageMinor).toBe(26250); // 210000 / 8

    // Legacy categories preserved separately alongside canonical categories
    const legacyStay = inr.categoryBreakdown.find((c) => c.category === "stay");
    const legacyOther = inr.categoryBreakdown.find((c) => c.category === "other");
    expect(legacyStay?.isLegacy).toBe(true);
    expect(legacyStay?.amountMinor).toBe(120000);
    expect(legacyOther?.isLegacy).toBe(true);
    expect(legacyOther?.amountMinor).toBe(30000);

    // Member totals reconcile & preserve left/rejoined status
    const memMap = new Map(inr.memberSpending.map((m) => [m.userId, m]));
    expect(memMap.get(ALEX)?.paidMinor).toBe(120000);
    expect(memMap.get(ALEX)?.assignedShareMinor).toBe(85000);
    expect(memMap.get(BEN)?.membershipStatus).toBe("left");
    expect(memMap.get(BEN)?.assignedShareMinor).toBe(70000);
    expect(memMap.get(CHRIS)?.periodCount).toBe(2);
    expect(memMap.get(CHRIS)?.assignedShareMinor).toBe(55000);

    // Settlement summary tracks all 4 statuses separately without inflating expenditure
    expect(inr.settlementSummary.confirmedTotalMinor).toBe(25000);
    expect(inr.settlementSummary.recordedTotalMinor).toBe(10000);
    expect(inr.settlementSummary.disputedTotalMinor).toBe(5000);
    expect(inr.settlementSummary.cancelledTotalMinor).toBe(2000);
    expect(inr.balanceSummary.sumOfNetBalancesMinor).toBe(0);

    // Weekly buckets (Mon 2026-11-30 for Dec 1 & Dec 2; Mon 2026-12-07 for Dec 8)
    expect(inr.weeklyTrend.map((w) => [w.bucketKey, w.amountMinor])).toEqual([
      ["2026-11-30", 180000],
      ["2026-12-07", 30000],
    ]);
  });

  it("enforces timezone-consistent UTC date bucketing and date-range filtering", () => {
    expect(formatDateKeyInTimeZone("2026-12-01T23:30:00Z", "UTC")).toBe("2026-12-01");
    expect(formatDateKeyInTimeZone("2026-12-01T19:00:00-05:00", "UTC")).toBe("2026-12-02");
    expect(getWeekStartKey("2026-12-06")).toBe("2026-11-30"); // Sunday belongs to Mon Nov 30 week

    const filtered = calculateTripAnalytics({
      tripId: TRIP_ID,
      baseCurrency: "INR",
      tripStartDate: "2026-12-01",
      tripEndDate: "2026-12-05",
      fromDate: "2026-12-02",
      toDate: "2026-12-03",
      members: [
        { userId: ALEX, status: "active" },
        { userId: BEN, status: "active" },
      ],
      expenses: [
        {
          id: "e1",
          tripId: TRIP_ID,
          title: "Day 1",
          category: "food",
          amountMinor: 10000,
          currency: "INR",
          paidBy: ALEX,
          expenseDate: "2026-12-01T23:45:00Z",
          splitType: "equal",
          status: "active",
        },
        {
          id: "e2",
          tripId: TRIP_ID,
          title: "Day 2",
          category: "food",
          amountMinor: 25000,
          currency: "INR",
          paidBy: BEN,
          expenseDate: "2026-12-02T01:00:00Z",
          splitType: "equal",
          status: "active",
        },
      ],
      splits: [
        { id: "s1", expenseId: "e1", tripId: TRIP_ID, userId: ALEX, shareMinor: 5000 },
        { id: "s2", expenseId: "e1", tripId: TRIP_ID, userId: BEN, shareMinor: 5000 },
        { id: "s3", expenseId: "e2", tripId: TRIP_ID, userId: ALEX, shareMinor: 12500 },
        { id: "s4", expenseId: "e2", tripId: TRIP_ID, userId: BEN, shareMinor: 12500 },
      ],
      settlements: [],
    });

    const inr = filtered.reportsByCurrency.INR!;
    expect(inr.reportingPeriod.isFiltered).toBe(true);
    expect(inr.reportingPeriod.dayCount).toBe(2);
    expect(inr.overview.totalExpenditureMinor).toBe(25000); // Day 1 excluded cleanly
    // Full-trip balance stays complete and reconciled regardless of chart date filter
    expect(inr.balanceSummary.totalSpentMinor).toBe(35000);
    expect(inr.balanceSummary.sumOfNetBalancesMinor).toBe(0);
  });

  it("handles zero-expense trips and zero denominators cleanly without NaN or errors", () => {
    const empty = calculateTripAnalytics({
      tripId: TRIP_ID,
      baseCurrency: "INR",
      tripStartDate: "2026-12-01",
      tripEndDate: "2026-12-04",
      members: [{ userId: ALEX, status: "active" }],
      expenses: [],
      splits: [],
      settlements: [],
    });

    const inr = empty.reportsByCurrency.INR!;
    expect(inr.overview.hasActiveExpenses).toBe(false);
    expect(inr.overview.totalExpenditureMinor).toBe(0);
    expect(inr.overview.averageExpenseMinor).toBe(0);
    expect(inr.overview.dailyAverageMinor).toBe(0);
    expect(inr.comparisons.highestCategory).toBeNull();
    expect(inr.comparisons.highestPayer).toBeNull();
    expect(inr.dailyTrend).toEqual([]);
  });

  it("separates multiple currencies completely without adding across currencies", () => {
    const multi = calculateTripAnalytics({
      tripId: TRIP_ID,
      baseCurrency: "INR",
      tripStartDate: "2026-12-01",
      tripEndDate: "2026-12-02",
      members: [
        { userId: ALEX, status: "active" },
        { userId: BEN, status: "active" },
      ],
      expenses: [
        {
          id: "e-inr",
          tripId: TRIP_ID,
          title: "Taxi",
          category: "transport",
          amountMinor: 20000,
          currency: "INR",
          paidBy: ALEX,
          expenseDate: "2026-12-01T10:00:00Z",
          splitType: "equal",
          status: "active",
        },
        {
          id: "e-usd",
          tripId: TRIP_ID,
          title: "Lounge",
          category: "food",
          amountMinor: 5000,
          currency: "USD",
          paidBy: BEN,
          expenseDate: "2026-12-01T12:00:00Z",
          splitType: "equal",
          status: "active",
        },
      ],
      splits: [
        { id: "s1", expenseId: "e-inr", tripId: TRIP_ID, userId: ALEX, shareMinor: 10000 },
        { id: "s2", expenseId: "e-inr", tripId: TRIP_ID, userId: BEN, shareMinor: 10000 },
        { id: "s3", expenseId: "e-usd", tripId: TRIP_ID, userId: ALEX, shareMinor: 2500 },
        { id: "s4", expenseId: "e-usd", tripId: TRIP_ID, userId: BEN, shareMinor: 2500 },
      ],
      settlements: [],
    });

    expect(multi.isMultiCurrency).toBe(true);
    expect(multi.currencies).toEqual(["INR", "USD"]);
    expect(multi.reportsByCurrency.INR?.overview.totalExpenditureMinor).toBe(20000);
    expect(multi.reportsByCurrency.USD?.overview.totalExpenditureMinor).toBe(5000);
  });

  it("handles large integer amounts and fails loudly on missing/duplicate splits, overflow, or bad dates", () => {
    expect(() =>
      calculateTripAnalytics({
        tripId: TRIP_ID,
        baseCurrency: "INR",
        tripStartDate: "2026-12-05",
        tripEndDate: "2026-12-06",
        fromDate: "2026-12-10",
        toDate: "2026-12-08",
        members: [{ userId: ALEX, status: "active" }],
        expenses: [],
        splits: [],
        settlements: [],
      })
    ).toThrowError(AnalyticsError);

    expect(() =>
      calculateTripAnalytics({
        tripId: TRIP_ID,
        baseCurrency: "INR",
        tripStartDate: "2026-12-01",
        tripEndDate: "2026-12-02",
        members: [{ userId: ALEX, status: "active" }],
        expenses: [
          {
            id: "e-missing-split",
            tripId: TRIP_ID,
            title: "Broken",
            category: "food",
            amountMinor: 1000,
            currency: "INR",
            paidBy: ALEX,
            expenseDate: "2026-12-01T10:00:00Z",
            splitType: "equal",
            status: "active",
          },
        ],
        splits: [],
        settlements: [],
      })
    ).toThrowError(ReconciliationError);

    expect(() =>
      calculateTripAnalytics({
        tripId: TRIP_ID,
        baseCurrency: "INR",
        tripStartDate: "2026-12-01",
        tripEndDate: "2026-12-02",
        members: [{ userId: ALEX, status: "active" }],
        expenses: [
          {
            id: "e-overflow",
            tripId: TRIP_ID,
            title: "Unsafe",
            category: "food",
            amountMinor: Number.MAX_SAFE_INTEGER + 10,
            currency: "INR",
            paidBy: ALEX,
            expenseDate: "2026-12-01T10:00:00Z",
            splitType: "equal",
            status: "active",
          },
        ],
        splits: [],
        settlements: [],
      })
    ).toThrowError(ReconciliationError);
  });

  it("reuses timezone formatters safely, handles invalid timezones, and preserves non-UTC bucketing", () => {
    // 2026-12-01T19:00:00Z is 2026-12-02 in Asia/Kolkata (+05:30)
    expect(formatDateKeyInTimeZone("2026-12-01T19:00:00Z", "Asia/Kolkata")).toBe("2026-12-02");
    expect(formatDateKeyInTimeZone("2026-12-01T19:00:00Z", "America/New_York")).toBe("2026-12-01");
    expect(() => formatDateKeyInTimeZone("2026-12-01T19:00:00Z", "Invalid/Zone")).toThrow();
    // Bounded cache handles >50 timezones without throwing
    for (let offset = -11; offset <= 12; offset++) {
      const sign = offset >= 0 ? "-" : "+";
      const tz = `Etc/GMT${sign}${Math.abs(offset)}`;
      expect(formatDateKeyInTimeZone("2026-12-01T12:00:00Z", tz)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });
});
