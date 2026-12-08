import {
  calculateMultiCurrencyTripBalances,
  calculateTripBalances,
  type BalanceExpenseInput,
  type BalanceMemberInput,
  type BalanceSettlementInput,
  type BalanceSplitInput,
  type TripBalanceSummary,
} from "@/engines/balance.engine";
import { simplifyDebts, type DebtSimplificationResult } from "@/engines/debt-simplification.engine";
import { EXPENSE_CATEGORIES } from "@/lib/constants/trip";
import type { ExpenseCategory } from "@/types";

export class AnalyticsError extends Error {
  public readonly code:
    | "INVALID_DATE_RANGE"
    | "INVALID_TIMEZONE"
    | "INVALID_TIMESTAMP"
    | "ANALYTICS_RECONCILIATION_MISMATCH";

  constructor(code: AnalyticsError["code"], message: string) {
    super(message);
    this.name = "AnalyticsError";
    this.code = code;
  }
}

export interface CategoryBreakdownItem {
  category: string;
  label: string;
  isLegacy: boolean;
  mappedCanonicalCategory: ExpenseCategory;
  amountMinor: number;
  expenseCount: number;
  shareBasisPoints: number; // 0..10000 (10000 = 100.00%)
}

export interface MemberSpendingItem {
  userId: string;
  membershipStatus: "active" | "left";
  periodCount: number;
  paidMinor: number;
  paidExpenseCount: number;
  assignedShareMinor: number;
  assignedSplitCount: number;
  netContributionMinor: number; // paidMinor - assignedShareMinor (for reporting window)
  paidShareBasisPoints: number;
  assignedShareBasisPoints: number;
}

export interface TimeSeriesBucketItem {
  bucketKey: string; // YYYY-MM-DD (UTC day or Monday UTC week start)
  label: string;
  amountMinor: number;
  expenseCount: number;
}

export interface SettlementAnalyticsSummary {
  confirmedCount: number;
  confirmedTotalMinor: number;
  recordedCount: number;
  recordedTotalMinor: number;
  disputedCount: number;
  disputedTotalMinor: number;
  cancelledCount: number;
  cancelledTotalMinor: number;
}

export interface ExpenseComparisonsSummary {
  highestCategory: CategoryBreakdownItem | null;
  lowestActiveCategory: CategoryBreakdownItem | null;
  highestPayer: MemberSpendingItem | null;
  highestConsumer: MemberSpendingItem | null;
  highestSpendingDay: TimeSeriesBucketItem | null;
  lowestActiveSpendingDay: TimeSeriesBucketItem | null;
}

export interface CurrencyAnalyticsReport {
  currency: string;
  reportingPeriod: {
    timeZone: string;
    fromDate: string;
    toDate: string;
    dayCount: number;
    isFiltered: boolean;
  };
  overview: {
    totalExpenditureMinor: number;
    activeExpenseCount: number;
    excludedVoidedCount: number;
    averageExpenseMinor: number; // Integer rounded minor units; denominator = activeExpenseCount (0 if count=0)
    dailyAverageMinor: number; // Integer rounded minor units; denominator = reportingPeriod.dayCount
    hasActiveExpenses: boolean;
  };
  categoryBreakdown: CategoryBreakdownItem[];
  memberSpending: MemberSpendingItem[];
  dailyTrend: TimeSeriesBucketItem[];
  weeklyTrend: TimeSeriesBucketItem[];
  comparisons: ExpenseComparisonsSummary;
  settlementSummary: SettlementAnalyticsSummary;
  balanceSummary: TripBalanceSummary;
  debtSimplification: DebtSimplificationResult;
  reconciled: true;
}

export interface TripAnalyticsInput {
  tripId: string;
  baseCurrency: string;
  tripStartDate: string;
  tripEndDate: string;
  timeZone?: string;
  fromDate?: string;
  toDate?: string;
  members: ReadonlyArray<BalanceMemberInput>;
  expenses: ReadonlyArray<BalanceExpenseInput>;
  splits: ReadonlyArray<BalanceSplitInput>;
  settlements: ReadonlyArray<BalanceSettlementInput>;
}

export interface TripAnalyticsReport {
  tripId: string;
  baseCurrency: string;
  timeZone: string;
  isMultiCurrency: boolean;
  currencies: string[];
  reportsByCurrency: Record<string, CurrencyAnalyticsReport>;
}

const CATEGORY_LABELS: Record<
  string,
  { label: string; isLegacy: boolean; canonical: ExpenseCategory }
> = {
  accommodation: { label: "Accommodation", isLegacy: false, canonical: "accommodation" },
  stay: { label: "Stay (Legacy · Accommodation)", isLegacy: true, canonical: "accommodation" },
  transport: { label: "Transport", isLegacy: false, canonical: "transport" },
  food: { label: "Food", isLegacy: false, canonical: "food" },
  activities: { label: "Activities", isLegacy: false, canonical: "activities" },
  shopping: { label: "Shopping", isLegacy: false, canonical: "shopping" },
  fuel: { label: "Fuel", isLegacy: false, canonical: "fuel" },
  miscellaneous: { label: "Miscellaneous", isLegacy: false, canonical: "miscellaneous" },
  other: { label: "Other (Legacy · Miscellaneous)", isLegacy: true, canonical: "miscellaneous" },
};

function addSafeInt(a: number, b: number, label: string): number {
  const sum = a + b;
  if (!Number.isSafeInteger(sum)) {
    throw new AnalyticsError(
      "ANALYTICS_RECONCILIATION_MISMATCH",
      `${label} exceeded safe integer range.`
    );
  }
  return sum;
}

function validateTimeZone(timeZone: string): string {
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date(0));
    return timeZone;
  } catch {
    throw new AnalyticsError("INVALID_TIMEZONE", `Invalid reporting timezone "${timeZone}".`);
  }
}

function validateDateKey(value: string, label: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new AnalyticsError("INVALID_DATE_RANGE", `${label} must be YYYY-MM-DD.`);
  }
  const ms = Date.parse(`${value}T00:00:00Z`);
  if (!Number.isFinite(ms)) {
    throw new AnalyticsError("INVALID_DATE_RANGE", `${label} is not a valid calendar date.`);
  }
  return value;
}

const MAX_TIMEZONE_FORMATTERS = 50;
const dateKeyFormatterCache = new Map<string, Intl.DateTimeFormat>();

function getDateKeyFormatter(timeZone: string): Intl.DateTimeFormat {
  const cached = dateKeyFormatterCache.get(timeZone);
  if (cached) {
    // Refresh insertion order for bounded LRU eviction
    dateKeyFormatterCache.delete(timeZone);
    dateKeyFormatterCache.set(timeZone, cached);
    return cached;
  }

  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });

  if (dateKeyFormatterCache.size >= MAX_TIMEZONE_FORMATTERS) {
    const oldestKey = dateKeyFormatterCache.keys().next().value;
    if (oldestKey !== undefined) {
      dateKeyFormatterCache.delete(oldestKey);
    }
  }
  dateKeyFormatterCache.set(timeZone, formatter);
  return formatter;
}

/**
 * Formats an ISO timestamp deterministically into YYYY-MM-DD in the explicit reporting timezone
 * (defaults to UTC), independent of browser or server host local timezone.
 */
export function formatDateKeyInTimeZone(isoTimestamp: string, timeZone: string = "UTC"): string {
  const ms = Date.parse(isoTimestamp);
  if (!Number.isFinite(ms)) {
    throw new AnalyticsError(
      "INVALID_TIMESTAMP",
      `Invalid expense timestamp encountered: "${isoTimestamp}".`
    );
  }
  if (timeZone === "UTC" && ms >= 0 && ms <= 253_402_300_799_999) {
    return new Date(ms).toISOString().slice(0, 10);
  }
  return getDateKeyFormatter(timeZone).format(new Date(ms));
}

function countInclusiveDays(fromDate: string, toDate: string): number {
  const startMs = Date.parse(`${fromDate}T00:00:00Z`);
  const endMs = Date.parse(`${toDate}T00:00:00Z`);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) {
    throw new AnalyticsError(
      "INVALID_DATE_RANGE",
      `Invalid reporting date range (${fromDate} to ${toDate}).`
    );
  }
  return Math.floor((endMs - startMs) / 86_400_000) + 1;
}

/**
 * Computes Monday-start ISO week key ("YYYY-MM-DD") strictly in UTC calendar arithmetic.
 */
export function getWeekStartKey(dateKey: string): string {
  const dt = new Date(`${dateKey}T00:00:00Z`);
  const dayOfWeek = dt.getUTCDay(); // 0=Sun..6=Sat
  const offsetToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  dt.setUTCDate(dt.getUTCDate() + offsetToMonday);
  return dt.toISOString().slice(0, 10);
}

export function formatBasisPointsPercent(basisPoints: number): string {
  const whole = Math.floor(basisPoints / 100);
  const dec = basisPoints % 100;
  return `${whole}.${String(dec).padStart(2, "0")}%`;
}

function buildCurrencyAnalytics(params: {
  tripId: string;
  currency: string;
  tripStartDate: string;
  tripEndDate: string;
  timeZone: string;
  fromDate?: string;
  toDate?: string;
  members: ReadonlyArray<BalanceMemberInput>;
  currencyExpenses: ReadonlyArray<BalanceExpenseInput>;
  currencySplits: ReadonlyArray<BalanceSplitInput>;
  currencySettlements: ReadonlyArray<BalanceSettlementInput>;
  balanceSummary: TripBalanceSummary;
}): CurrencyAnalyticsReport {
  const {
    currency,
    tripStartDate,
    tripEndDate,
    timeZone,
    fromDate,
    toDate,
    members,
    currencyExpenses,
    currencySplits,
    currencySettlements,
    balanceSummary,
  } = params;

  const isFiltered = Boolean(fromDate || toDate);
  const splitsByExpense = new Map<string, BalanceSplitInput[]>();
  for (const split of currencySplits) {
    const list = splitsByExpense.get(split.expenseId) ?? [];
    list.push(split);
    splitsByExpense.set(split.expenseId, list);
  }

  let earliestActiveDay: string | null = null;
  let latestActiveDay: string | null = null;
  const activeCurrencyExpenses: Array<{ expense: BalanceExpenseInput; dateKey: string }> = [];
  let excludedVoidedCount = 0;

  for (const expense of currencyExpenses) {
    if (expense.status === "voided") {
      excludedVoidedCount += 1;
      continue;
    }
    const dateKey = formatDateKeyInTimeZone(expense.expenseDate, timeZone);
    if (!earliestActiveDay || dateKey < earliestActiveDay) earliestActiveDay = dateKey;
    if (!latestActiveDay || dateKey > latestActiveDay) latestActiveDay = dateKey;

    if (fromDate && dateKey < fromDate) continue;
    if (toDate && dateKey > toDate) continue;

    activeCurrencyExpenses.push({ expense, dateKey });
  }

  const effectiveFrom =
    fromDate ??
    (earliestActiveDay && earliestActiveDay < tripStartDate ? earliestActiveDay : tripStartDate);
  const effectiveTo =
    toDate ?? (latestActiveDay && latestActiveDay > tripEndDate ? latestActiveDay : tripEndDate);
  const normalizedTo = effectiveTo < effectiveFrom ? effectiveFrom : effectiveTo;
  const dayCount = countInclusiveDays(effectiveFrom, normalizedTo);

  // Accumulators using strict integer minor units
  let totalExpenditureMinor = 0;
  const categoryAccum = new Map<string, { amountMinor: number; expenseCount: number }>();

  // Seed canonical categories so empty trips / categories remain inspectable without gaps
  for (const cat of EXPENSE_CATEGORIES) {
    categoryAccum.set(cat.value, { amountMinor: 0, expenseCount: 0 });
  }

  const memberAccum = new Map<
    string,
    {
      membershipStatus: "active" | "left";
      periodCount: number;
      paidMinor: number;
      paidExpenseCount: number;
      assignedShareMinor: number;
      assignedSplitCount: number;
    }
  >();

  for (const m of members) {
    memberAccum.set(m.userId, {
      membershipStatus: m.status,
      periodCount: m.periodCount ?? 1,
      paidMinor: 0,
      paidExpenseCount: 0,
      assignedShareMinor: 0,
      assignedSplitCount: 0,
    });
  }

  const dailyAccum = new Map<string, { amountMinor: number; expenseCount: number }>();
  const weeklyAccum = new Map<string, { amountMinor: number; expenseCount: number }>();

  for (const { expense, dateKey } of activeCurrencyExpenses) {
    totalExpenditureMinor = addSafeInt(
      totalExpenditureMinor,
      expense.amountMinor,
      "Analytics total expenditure"
    );

    const catEntry = categoryAccum.get(expense.category) ?? { amountMinor: 0, expenseCount: 0 };
    catEntry.amountMinor = addSafeInt(catEntry.amountMinor, expense.amountMinor, "Category total");
    catEntry.expenseCount += 1;
    categoryAccum.set(expense.category, catEntry);

    const payer = memberAccum.get(expense.paidBy);
    if (!payer) {
      throw new AnalyticsError(
        "ANALYTICS_RECONCILIATION_MISMATCH",
        `Expense "${expense.id}" payer "${expense.paidBy}" missing from trip members.`
      );
    }
    payer.paidMinor = addSafeInt(payer.paidMinor, expense.amountMinor, "Member paid total");
    payer.paidExpenseCount += 1;

    const expenseSplits = splitsByExpense.get(expense.id) ?? [];
    for (const sp of expenseSplits) {
      const participant = memberAccum.get(sp.userId);
      if (!participant) {
        throw new AnalyticsError(
          "ANALYTICS_RECONCILIATION_MISMATCH",
          `Split "${sp.id}" participant "${sp.userId}" missing from trip members.`
        );
      }
      participant.assignedShareMinor = addSafeInt(
        participant.assignedShareMinor,
        sp.shareMinor,
        "Member assigned share total"
      );
      participant.assignedSplitCount += 1;
    }

    const dayEntry = dailyAccum.get(dateKey) ?? { amountMinor: 0, expenseCount: 0 };
    dayEntry.amountMinor = addSafeInt(dayEntry.amountMinor, expense.amountMinor, "Daily total");
    dayEntry.expenseCount += 1;
    dailyAccum.set(dateKey, dayEntry);

    const weekKey = getWeekStartKey(dateKey);
    const weekEntry = weeklyAccum.get(weekKey) ?? { amountMinor: 0, expenseCount: 0 };
    weekEntry.amountMinor = addSafeInt(weekEntry.amountMinor, expense.amountMinor, "Weekly total");
    weekEntry.expenseCount += 1;
    weeklyAccum.set(weekKey, weekEntry);
  }

  // Category breakdown (preserving legacy 'stay' / 'other' separately whenever present)
  const categoryBreakdown: CategoryBreakdownItem[] = [];
  let sumCategoryMinor = 0;
  for (const [catKey, stats] of categoryAccum.entries()) {
    const meta = CATEGORY_LABELS[catKey] ?? {
      label: catKey,
      isLegacy: true,
      canonical: "miscellaneous" as ExpenseCategory,
    };
    if (meta.isLegacy && stats.expenseCount === 0 && stats.amountMinor === 0) {
      continue;
    }
    sumCategoryMinor = addSafeInt(sumCategoryMinor, stats.amountMinor, "Category sum check");
    const shareBasisPoints =
      totalExpenditureMinor > 0
        ? Math.round((stats.amountMinor * 10000) / totalExpenditureMinor)
        : 0;
    categoryBreakdown.push({
      category: catKey,
      label: meta.label,
      isLegacy: meta.isLegacy,
      mappedCanonicalCategory: meta.canonical,
      amountMinor: stats.amountMinor,
      expenseCount: stats.expenseCount,
      shareBasisPoints,
    });
  }
  categoryBreakdown.sort((a, b) => {
    if (b.amountMinor !== a.amountMinor) return b.amountMinor - a.amountMinor;
    return a.category.localeCompare(b.category);
  });

  // Member spending breakdown
  const memberSpending: MemberSpendingItem[] = [];
  let sumMemberPaidMinor = 0;
  let sumMemberShareMinor = 0;
  for (const [userId, stats] of memberAccum.entries()) {
    sumMemberPaidMinor = addSafeInt(sumMemberPaidMinor, stats.paidMinor, "Member paid sum check");
    sumMemberShareMinor = addSafeInt(
      sumMemberShareMinor,
      stats.assignedShareMinor,
      "Member share sum check"
    );
    memberSpending.push({
      userId,
      membershipStatus: stats.membershipStatus,
      periodCount: stats.periodCount,
      paidMinor: stats.paidMinor,
      paidExpenseCount: stats.paidExpenseCount,
      assignedShareMinor: stats.assignedShareMinor,
      assignedSplitCount: stats.assignedSplitCount,
      netContributionMinor: stats.paidMinor - stats.assignedShareMinor,
      paidShareBasisPoints:
        totalExpenditureMinor > 0
          ? Math.round((stats.paidMinor * 10000) / totalExpenditureMinor)
          : 0,
      assignedShareBasisPoints:
        totalExpenditureMinor > 0
          ? Math.round((stats.assignedShareMinor * 10000) / totalExpenditureMinor)
          : 0,
    });
  }
  memberSpending.sort((a, b) => {
    if (b.assignedShareMinor !== a.assignedShareMinor) {
      return b.assignedShareMinor - a.assignedShareMinor;
    }
    if (b.paidMinor !== a.paidMinor) return b.paidMinor - a.paidMinor;
    return a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0;
  });

  // Daily and weekly sorted time series (using explicit UTC day labels)
  const dailyTrend: TimeSeriesBucketItem[] = [...dailyAccum.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([bucketKey, stats]) => ({
      bucketKey,
      label: bucketKey,
      amountMinor: stats.amountMinor,
      expenseCount: stats.expenseCount,
    }));

  const weeklyTrend: TimeSeriesBucketItem[] = [...weeklyAccum.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([bucketKey, stats]) => ({
      bucketKey,
      label: `Week of ${bucketKey}`,
      amountMinor: stats.amountMinor,
      expenseCount: stats.expenseCount,
    }));

  const sumDailyMinor = dailyTrend.reduce(
    (s, d) => addSafeInt(s, d.amountMinor, "Daily sum check"),
    0
  );
  const sumWeeklyMinor = weeklyTrend.reduce(
    (s, w) => addSafeInt(s, w.amountMinor, "Weekly sum check"),
    0
  );

  // Critical Stage 08 reconciliation invariants
  if (
    sumCategoryMinor !== totalExpenditureMinor ||
    sumMemberPaidMinor !== totalExpenditureMinor ||
    sumMemberShareMinor !== totalExpenditureMinor ||
    sumDailyMinor !== totalExpenditureMinor ||
    sumWeeklyMinor !== totalExpenditureMinor
  ) {
    throw new AnalyticsError(
      "ANALYTICS_RECONCILIATION_MISMATCH",
      `Analytics aggregation mismatch for ${currency}: total=${totalExpenditureMinor}, categories=${sumCategoryMinor}, paid=${sumMemberPaidMinor}, shares=${sumMemberShareMinor}, daily=${sumDailyMinor}.`
    );
  }

  // Settlement totals by status (NEVER mixed into expenditure totals)
  const settlementSummary: SettlementAnalyticsSummary = {
    confirmedCount: 0,
    confirmedTotalMinor: 0,
    recordedCount: 0,
    recordedTotalMinor: 0,
    disputedCount: 0,
    disputedTotalMinor: 0,
    cancelledCount: 0,
    cancelledTotalMinor: 0,
  };

  for (const s of currencySettlements) {
    if (s.status === "confirmed") {
      settlementSummary.confirmedCount += 1;
      settlementSummary.confirmedTotalMinor = addSafeInt(
        settlementSummary.confirmedTotalMinor,
        s.amountMinor,
        "Confirmed settlements total"
      );
    } else if (s.status === "recorded") {
      settlementSummary.recordedCount += 1;
      settlementSummary.recordedTotalMinor = addSafeInt(
        settlementSummary.recordedTotalMinor,
        s.amountMinor,
        "Recorded settlements total"
      );
    } else if (s.status === "disputed") {
      settlementSummary.disputedCount += 1;
      settlementSummary.disputedTotalMinor = addSafeInt(
        settlementSummary.disputedTotalMinor,
        s.amountMinor,
        "Disputed settlements total"
      );
    } else if (s.status === "cancelled") {
      settlementSummary.cancelledCount += 1;
      settlementSummary.cancelledTotalMinor = addSafeInt(
        settlementSummary.cancelledTotalMinor,
        s.amountMinor,
        "Cancelled settlements total"
      );
    }
  }

  // Reconcile settlement counts against balance engine
  if (
    settlementSummary.confirmedCount !== balanceSummary.confirmedSettlementCount ||
    settlementSummary.recordedCount !== balanceSummary.unconfirmedSettlementCount ||
    settlementSummary.disputedCount !== balanceSummary.disputedSettlementCount ||
    settlementSummary.cancelledCount !== balanceSummary.cancelledSettlementCount
  ) {
    throw new AnalyticsError(
      "ANALYTICS_RECONCILIATION_MISMATCH",
      `Settlement summary counts do not reconcile with Stage 06/07 balance summary for ${currency}.`
    );
  }

  const activeCategories = categoryBreakdown.filter((c) => c.amountMinor > 0);
  const highestCategory = activeCategories[0] ?? null;
  const lowestActiveCategory =
    activeCategories.length > 0 ? (activeCategories[activeCategories.length - 1] ?? null) : null;

  const activePayers = [...memberSpending]
    .filter((m) => m.paidMinor > 0)
    .sort((a, b) => b.paidMinor - a.paidMinor || a.userId.localeCompare(b.userId));
  const activeConsumers = [...memberSpending]
    .filter((m) => m.assignedShareMinor > 0)
    .sort(
      (a, b) => b.assignedShareMinor - a.assignedShareMinor || a.userId.localeCompare(b.userId)
    );

  const sortedDaysBySpend = [...dailyTrend].sort(
    (a, b) => b.amountMinor - a.amountMinor || a.bucketKey.localeCompare(b.bucketKey)
  );

  const activeExpenseCount = activeCurrencyExpenses.length;
  const averageExpenseMinor =
    activeExpenseCount > 0 ? Math.round(totalExpenditureMinor / activeExpenseCount) : 0;
  const dailyAverageMinor = dayCount > 0 ? Math.round(totalExpenditureMinor / dayCount) : 0;

  const debtSimplification = simplifyDebts(
    balanceSummary.memberBalances.map((m) => ({
      userId: m.userId,
      netMinor: m.netMinor,
    })),
    currency
  );

  return {
    currency,
    reportingPeriod: {
      timeZone,
      fromDate: effectiveFrom,
      toDate: normalizedTo,
      dayCount,
      isFiltered,
    },
    overview: {
      totalExpenditureMinor,
      activeExpenseCount,
      excludedVoidedCount,
      averageExpenseMinor,
      dailyAverageMinor,
      hasActiveExpenses: activeExpenseCount > 0,
    },
    categoryBreakdown,
    memberSpending,
    dailyTrend,
    weeklyTrend,
    comparisons: {
      highestCategory,
      lowestActiveCategory,
      highestPayer: activePayers[0] ?? null,
      highestConsumer: activeConsumers[0] ?? null,
      highestSpendingDay: sortedDaysBySpend[0] ?? null,
      lowestActiveSpendingDay:
        sortedDaysBySpend.length > 0
          ? (sortedDaysBySpend[sortedDaysBySpend.length - 1] ?? null)
          : null,
    },
    settlementSummary,
    balanceSummary,
    debtSimplification,
    reconciled: true,
  };
}

/**
 * Pure deterministic Stage 08 Trip Analytics Engine.
 *
 * - Evaluates expense totals in integer minor units strictly separated per currency.
 * - Reconciles full-trip balance & settlement positions via Stage 06/07 `calculateTripBalances`.
 * - Buckets expenses deterministically in the configured UTC/IANA timezone.
 * - Enforces sum invariants across categories, payers, split shares, daily/weekly buckets, and settlements.
 */
export function calculateTripAnalytics(input: TripAnalyticsInput): TripAnalyticsReport {
  const timeZone = validateTimeZone(input.timeZone ?? "UTC");
  const tripStartDate = validateDateKey(input.tripStartDate, "Trip startDate");
  const tripEndDate = validateDateKey(input.tripEndDate, "Trip endDate");

  const fromDate = input.fromDate ? validateDateKey(input.fromDate, "Filter fromDate") : undefined;
  const toDate = input.toDate ? validateDateKey(input.toDate, "Filter toDate") : undefined;
  if (fromDate && toDate && fromDate > toDate) {
    throw new AnalyticsError("INVALID_DATE_RANGE", "Filter start date cannot be after end date.");
  }

  const baseCurrency = input.baseCurrency.trim().toUpperCase();
  const activeCurrencies = new Set<string>();
  for (const e of input.expenses) {
    if (e.status === "active") {
      activeCurrencies.add(e.currency.trim().toUpperCase());
    }
  }
  for (const s of input.settlements) {
    if (s.status === "confirmed" || s.status === "recorded" || s.status === "disputed") {
      activeCurrencies.add(s.currency.trim().toUpperCase());
    }
  }

  const isMultiCurrency =
    activeCurrencies.size > 1 ||
    (activeCurrencies.size === 1 && !activeCurrencies.has(baseCurrency));

  const balanceMap: Record<string, TripBalanceSummary> = isMultiCurrency
    ? calculateMultiCurrencyTripBalances({
        tripId: input.tripId,
        fallbackCurrency: baseCurrency,
        members: input.members,
        expenses: input.expenses,
        splits: input.splits,
        settlements: input.settlements,
        includeBreakdown: false,
      })
    : {
        [baseCurrency]: calculateTripBalances({
          tripId: input.tripId,
          baseCurrency,
          members: input.members,
          expenses: input.expenses,
          splits: input.splits,
          settlements: input.settlements,
          includeBreakdown: false,
        }),
      };

  const currencies = Object.keys(balanceMap).sort();
  const reportsByCurrency: Record<string, CurrencyAnalyticsReport> = {};

  for (const currency of currencies) {
    const balanceSummary = balanceMap[currency]!;
    const currencyExpenses = isMultiCurrency
      ? input.expenses.filter(
          (e) => e.status === "voided" || e.currency.trim().toUpperCase() === currency
        )
      : input.expenses;
    const expenseIdSet = new Set(currencyExpenses.map((e) => e.id));
    const currencySplits = input.splits.filter((sp) => expenseIdSet.has(sp.expenseId));
    const currencySettlements = input.settlements.filter(
      (st) => st.currency.trim().toUpperCase() === currency
    );

    reportsByCurrency[currency] = buildCurrencyAnalytics({
      tripId: input.tripId,
      currency,
      tripStartDate,
      tripEndDate,
      timeZone,
      fromDate,
      toDate,
      members: input.members,
      currencyExpenses,
      currencySplits,
      currencySettlements,
      balanceSummary,
    });
  }

  return {
    tripId: input.tripId,
    baseCurrency,
    timeZone,
    isMultiCurrency,
    currencies,
    reportsByCurrency,
  };
}
