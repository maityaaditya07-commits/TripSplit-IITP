import type { SettlementStatus, SplitType } from "@/types";

export type MemberBalanceStatus = "owes" | "receives" | "settled";

export interface BalanceMemberInput {
  userId: string;
  status: "active" | "left";
  periodCount?: number;
}

export interface BalanceExpenseInput {
  id: string;
  tripId: string;
  title: string;
  category: string;
  amountMinor: number;
  currency: string;
  paidBy: string;
  expenseDate: string;
  splitType: SplitType;
  status: "active" | "voided";
}

export interface BalanceSplitInput {
  id: string;
  expenseId: string;
  tripId: string;
  userId: string;
  shareMinor: number;
  isAdminOverride?: boolean;
}

export interface BalanceSettlementInput {
  id: string;
  tripId: string;
  fromUserId: string;
  toUserId: string;
  amountMinor: number;
  currency: string;
  status: SettlementStatus;
}

export interface MemberPaidExpenseItem {
  expenseId: string;
  title: string;
  category: string;
  amountMinor: number;
  expenseDate: string;
  splitType: SplitType;
}

export interface MemberAssignedShareItem {
  expenseId: string;
  title: string;
  category: string;
  shareMinor: number;
  expenseAmountMinor: number;
  paidBy: string;
  expenseDate: string;
  splitType: SplitType;
  isAdminOverride: boolean;
}

export interface MemberBalanceRecord {
  userId: string;
  membershipStatus: "active" | "left";
  periodCount: number;
  totalPaidMinor: number;
  totalShareMinor: number;
  expenseNetMinor: number;
  confirmedSettlementPaidMinor: number;
  confirmedSettlementReceivedMinor: number;
  netMinor: number;
  status: MemberBalanceStatus;
  hasActivity: boolean;
  paidExpenses: MemberPaidExpenseItem[];
  assignedShares: MemberAssignedShareItem[];
}

export interface ReconciliationDiagnostics {
  tripId: string;
  currency?: string;
  expenseId?: string;
  splitId?: string;
  userId?: string;
  expectedMinor?: number;
  actualMinor?: number;
  detail?: string;
}

export type ReconciliationErrorCode =
  | "INVALID_TRIP"
  | "DUPLICATE_MEMBER"
  | "CROSS_TRIP_RECORD"
  | "ORPHAN_SPLIT"
  | "INVALID_CURRENCY"
  | "CURRENCY_MISMATCH"
  | "INVALID_AMOUNT"
  | "INVALID_PAYER"
  | "INVALID_PARTICIPANT"
  | "MISSING_SPLITS"
  | "DUPLICATE_SPLIT"
  | "EXPENSE_ALLOCATION_MISMATCH"
  | "TOTAL_MISMATCH"
  | "NET_BALANCE_NON_ZERO"
  | "INVALID_SETTLEMENT";

export class ReconciliationError extends Error {
  public readonly code: ReconciliationErrorCode;
  public readonly diagnostics: ReconciliationDiagnostics;

  constructor(
    code: ReconciliationErrorCode,
    message: string,
    diagnostics: ReconciliationDiagnostics
  ) {
    super(message);
    this.name = "ReconciliationError";
    this.code = code;
    this.diagnostics = diagnostics;
  }
}

export interface TripBalanceCalculationInput {
  tripId: string;
  baseCurrency: string;
  members: ReadonlyArray<BalanceMemberInput>;
  expenses: ReadonlyArray<BalanceExpenseInput>;
  splits: ReadonlyArray<BalanceSplitInput>;
  settlements?: ReadonlyArray<BalanceSettlementInput>;
  /**
   * When false, skips allocating per-expense `paidExpenses` and `assignedShares`
   * breakdown arrays (e.g., for analytics aggregation), cutting peak heap allocations
   * dramatically on large ledgers while preserving all totals and invariants.
   */
  includeBreakdown?: boolean;
}

export interface TripBalanceSummary {
  tripId: string;
  currency: string;
  totalSpentMinor: number;
  totalPaidMinor: number;
  totalAssignedShareMinor: number;
  totalOutstandingMinor: number;
  activeExpenseCount: number;
  excludedVoidedCount: number;
  confirmedSettlementCount: number;
  unconfirmedSettlementCount: number;
  disputedSettlementCount: number;
  cancelledSettlementCount: number;
  oweCount: number;
  receiveCount: number;
  settledCount: number;
  sumOfNetBalancesMinor: number;
  isReconciled: true;
  memberBalances: MemberBalanceRecord[];
}

function addSafeInt(
  a: number,
  b: number,
  diagnostics: ReconciliationDiagnostics,
  label: string
): number {
  const sum = a + b;
  if (!Number.isSafeInteger(sum)) {
    throw new ReconciliationError(
      "INVALID_AMOUNT",
      `${label} exceeded safe integer precision.`,
      diagnostics
    );
  }
  return sum;
}

function normalizeCurrencyCode(currency: string, tripId: string, expenseId?: string): string {
  const normalized = currency.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(normalized)) {
    throw new ReconciliationError(
      "INVALID_CURRENCY",
      `Invalid 3-letter currency code "${currency}".`,
      { tripId, currency, expenseId }
    );
  }
  return normalized;
}

function compareUserIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Pure deterministic integer-minor-unit Trip Balance & Reconciliation Engine.
 *
 * Accounting formula per member:
 *   `expenseNetMinor = totalPaidMinor - totalShareMinor`
 *   `netMinor = expenseNetMinor + confirmedSettlementPaidMinor - confirmedSettlementReceivedMinor`
 *
 * Positive `netMinor` -> member should receive money (`receives`).
 * Negative `netMinor` -> member owes money (`owes`).
 * Zero `netMinor` -> member is settled (`settled`), while preserving `hasActivity` so
 * inactive members are never misrepresented as having completed payments.
 *
 * Voided expenses (`status === "voided"`) and unconfirmed/cancelled settlements
 * (`status !== "confirmed"`) never alter active financial balances.
 *
 * Fails loudly with `ReconciliationError` whenever any reconciliation invariant fails.
 */
export function calculateTripBalances(input: TripBalanceCalculationInput): TripBalanceSummary {
  const {
    tripId,
    baseCurrency,
    members,
    expenses,
    splits,
    settlements = [],
    includeBreakdown = true,
  } = input;

  if (!tripId || typeof tripId !== "string") {
    throw new ReconciliationError("INVALID_TRIP", "A valid tripId is required.", {
      tripId: String(tripId ?? ""),
    });
  }

  const normalizedBaseCurrency = normalizeCurrencyCode(baseCurrency, tripId);

  const memberMap = new Map<
    string,
    {
      membershipStatus: "active" | "left";
      periodCount: number;
      totalPaidMinor: number;
      totalShareMinor: number;
      confirmedSettlementPaidMinor: number;
      confirmedSettlementReceivedMinor: number;
      hasExpenseParticipation: boolean;
      paidExpenses: MemberPaidExpenseItem[];
      assignedShares: MemberAssignedShareItem[];
    }
  >();

  for (const member of members) {
    if (!member.userId) {
      throw new ReconciliationError("INVALID_PARTICIPANT", "Member entry is missing userId.", {
        tripId,
      });
    }
    if (memberMap.has(member.userId)) {
      throw new ReconciliationError(
        "DUPLICATE_MEMBER",
        `Duplicate trip member "${member.userId}" supplied to balance engine.`,
        { tripId, userId: member.userId }
      );
    }
    memberMap.set(member.userId, {
      membershipStatus: member.status,
      periodCount: member.periodCount ?? 1,
      totalPaidMinor: 0,
      totalShareMinor: 0,
      confirmedSettlementPaidMinor: 0,
      confirmedSettlementReceivedMinor: 0,
      hasExpenseParticipation: false,
      paidExpenses: [],
      assignedShares: [],
    });
  }

  const expenseMap = new Map<string, BalanceExpenseInput>();
  for (const expense of expenses) {
    if (expense.tripId !== tripId) {
      throw new ReconciliationError(
        "CROSS_TRIP_RECORD",
        `Expense "${expense.id}" belongs to trip "${expense.tripId}", expected "${tripId}".`,
        { tripId, expenseId: expense.id, detail: `expense.tripId=${expense.tripId}` }
      );
    }
    if (expenseMap.has(expense.id)) {
      throw new ReconciliationError(
        "DUPLICATE_SPLIT",
        `Duplicate expense ID "${expense.id}" encountered during reconciliation.`,
        { tripId, expenseId: expense.id }
      );
    }
    expenseMap.set(expense.id, expense);
  }

  // Group persisted splits by expense_id while auditing cross-trip & duplicate invariants
  const splitsByExpense = new Map<string, BalanceSplitInput[]>();
  for (const split of splits) {
    if (split.tripId !== tripId) {
      throw new ReconciliationError(
        "CROSS_TRIP_RECORD",
        `Expense split "${split.id}" belongs to trip "${split.tripId}", expected "${tripId}".`,
        { tripId, expenseId: split.expenseId, splitId: split.id }
      );
    }
    if (!expenseMap.has(split.expenseId)) {
      throw new ReconciliationError(
        "ORPHAN_SPLIT",
        `Expense split "${split.id}" references missing expense "${split.expenseId}".`,
        { tripId, expenseId: split.expenseId, splitId: split.id }
      );
    }
    const list = splitsByExpense.get(split.expenseId) ?? [];
    list.push(split);
    splitsByExpense.set(split.expenseId, list);
  }

  let totalSpentMinor = 0;
  let activeExpenseCount = 0;
  let excludedVoidedCount = 0;

  // Deterministic processing order by expenseDate desc, then id asc (pre-parse timestamps once)
  const expenseMsById = new Map<string, number>();
  for (const expense of expenses) {
    expenseMsById.set(expense.id, Date.parse(expense.expenseDate));
  }
  const orderedExpenses = [...expenses].sort((a, b) => {
    const timeDiff = (expenseMsById.get(b.id) ?? NaN) - (expenseMsById.get(a.id) ?? NaN);
    if (!Number.isNaN(timeDiff) && timeDiff !== 0) return timeDiff;
    return compareUserIds(a.id, b.id);
  });

  for (const expense of orderedExpenses) {
    if (expense.status === "voided") {
      excludedVoidedCount += 1;
      continue;
    }

    const expenseCurrency = normalizeCurrencyCode(expense.currency, tripId, expense.id);
    if (expenseCurrency !== normalizedBaseCurrency) {
      throw new ReconciliationError(
        "CURRENCY_MISMATCH",
        `Expense "${expense.title}" (${expense.id}) uses currency ${expenseCurrency}, expected ${normalizedBaseCurrency}.`,
        {
          tripId,
          expenseId: expense.id,
          currency: expenseCurrency,
          detail: `Expected trip base currency ${normalizedBaseCurrency}, found ${expenseCurrency}`,
        }
      );
    }

    if (!Number.isSafeInteger(expense.amountMinor) || expense.amountMinor <= 0) {
      throw new ReconciliationError(
        "INVALID_AMOUNT",
        `Active expense "${expense.title}" (${expense.id}) has invalid amountMinor=${expense.amountMinor}.`,
        { tripId, expenseId: expense.id, actualMinor: expense.amountMinor }
      );
    }

    const payerRecord = memberMap.get(expense.paidBy);
    if (!payerRecord) {
      throw new ReconciliationError(
        "INVALID_PAYER",
        `Expense "${expense.title}" (${expense.id}) payer "${expense.paidBy}" is not a member of trip "${tripId}".`,
        { tripId, expenseId: expense.id, userId: expense.paidBy }
      );
    }

    const expenseSplits = splitsByExpense.get(expense.id) ?? [];
    if (expenseSplits.length === 0) {
      throw new ReconciliationError(
        "MISSING_SPLITS",
        `Active expense "${expense.title}" (${expense.id}) has no persisted split allocations.`,
        { tripId, expenseId: expense.id, expectedMinor: expense.amountMinor, actualMinor: 0 }
      );
    }

    const seenParticipants = new Set<string>();
    let expenseSplitSum = 0;

    for (const split of expenseSplits) {
      if (seenParticipants.has(split.userId)) {
        throw new ReconciliationError(
          "DUPLICATE_SPLIT",
          `Expense "${expense.title}" (${expense.id}) has duplicate split rows for member "${split.userId}".`,
          { tripId, expenseId: expense.id, splitId: split.id, userId: split.userId }
        );
      }
      seenParticipants.add(split.userId);

      const participantRecord = memberMap.get(split.userId);
      if (!participantRecord) {
        throw new ReconciliationError(
          "INVALID_PARTICIPANT",
          `Split "${split.id}" on expense "${expense.id}" references non-member "${split.userId}".`,
          { tripId, expenseId: expense.id, splitId: split.id, userId: split.userId }
        );
      }

      if (!Number.isSafeInteger(split.shareMinor) || split.shareMinor < 0) {
        throw new ReconciliationError(
          "INVALID_AMOUNT",
          `Split "${split.id}" on expense "${expense.id}" has invalid shareMinor=${split.shareMinor}.`,
          { tripId, expenseId: expense.id, splitId: split.id, actualMinor: split.shareMinor }
        );
      }

      expenseSplitSum = addSafeInt(
        expenseSplitSum,
        split.shareMinor,
        { tripId, expenseId: expense.id, splitId: split.id },
        "Expense split sum"
      );
    }

    if (expenseSplitSum !== expense.amountMinor) {
      throw new ReconciliationError(
        "EXPENSE_ALLOCATION_MISMATCH",
        `Expense "${expense.title}" (${expense.id}) split sum (${expenseSplitSum}) does not equal expense amount (${expense.amountMinor}).`,
        {
          tripId,
          expenseId: expense.id,
          expectedMinor: expense.amountMinor,
          actualMinor: expenseSplitSum,
        }
      );
    }

    // Apply verified credit to payer and debits to participants
    activeExpenseCount += 1;
    totalSpentMinor = addSafeInt(
      totalSpentMinor,
      expense.amountMinor,
      { tripId, expenseId: expense.id },
      "Trip total spend"
    );

    payerRecord.totalPaidMinor = addSafeInt(
      payerRecord.totalPaidMinor,
      expense.amountMinor,
      { tripId, expenseId: expense.id, userId: expense.paidBy },
      "Member paid total"
    );
    payerRecord.hasExpenseParticipation = true;
    if (includeBreakdown) {
      payerRecord.paidExpenses.push({
        expenseId: expense.id,
        title: expense.title,
        category: expense.category,
        amountMinor: expense.amountMinor,
        expenseDate: expense.expenseDate,
        splitType: expense.splitType,
      });
    }

    for (const split of expenseSplits) {
      const participantRecord = memberMap.get(split.userId)!;
      participantRecord.totalShareMinor = addSafeInt(
        participantRecord.totalShareMinor,
        split.shareMinor,
        { tripId, expenseId: expense.id, userId: split.userId },
        "Member share total"
      );
      participantRecord.hasExpenseParticipation = true;
      if (includeBreakdown) {
        participantRecord.assignedShares.push({
          expenseId: expense.id,
          title: expense.title,
          category: expense.category,
          shareMinor: split.shareMinor,
          expenseAmountMinor: expense.amountMinor,
          paidBy: expense.paidBy,
          expenseDate: expense.expenseDate,
          splitType: expense.splitType,
          isAdminOverride: Boolean(split.isAdminOverride),
        });
      }
    }
  }

  // Settlement accounting boundary: only valid 'confirmed' settlements affect final net balances.
  // 'recorded' (pending), 'disputed', and 'cancelled' rows never mutate net balances.
  // All settlement rows are validated for trip scope, uniqueness, amount, currency, and parties.
  let confirmedSettlementCount = 0;
  let unconfirmedSettlementCount = 0;
  let disputedSettlementCount = 0;
  let cancelledSettlementCount = 0;
  const seenSettlementIds = new Set<string>();

  for (const settlement of settlements) {
    if (settlement.tripId !== tripId) {
      throw new ReconciliationError(
        "CROSS_TRIP_RECORD",
        `Settlement "${settlement.id}" belongs to trip "${settlement.tripId}", expected "${tripId}".`,
        { tripId, detail: `settlementId=${settlement.id}` }
      );
    }

    if (seenSettlementIds.has(settlement.id)) {
      throw new ReconciliationError(
        "INVALID_SETTLEMENT",
        `Duplicate settlement ID "${settlement.id}" encountered during reconciliation.`,
        { tripId, detail: `settlementId=${settlement.id}` }
      );
    }
    seenSettlementIds.add(settlement.id);

    const sCurrency = normalizeCurrencyCode(settlement.currency, tripId);
    if (sCurrency !== normalizedBaseCurrency) {
      throw new ReconciliationError(
        "CURRENCY_MISMATCH",
        `Settlement "${settlement.id}" uses currency ${sCurrency}, expected ${normalizedBaseCurrency}.`,
        { tripId, currency: sCurrency, detail: `settlementId=${settlement.id}` }
      );
    }

    if (
      settlement.fromUserId === settlement.toUserId ||
      !Number.isSafeInteger(settlement.amountMinor) ||
      settlement.amountMinor <= 0
    ) {
      throw new ReconciliationError(
        "INVALID_SETTLEMENT",
        `Settlement "${settlement.id}" has invalid parties or amount.`,
        { tripId, actualMinor: settlement.amountMinor, detail: `settlementId=${settlement.id}` }
      );
    }

    const sender = memberMap.get(settlement.fromUserId);
    const receiver = memberMap.get(settlement.toUserId);
    if (!sender || !receiver) {
      throw new ReconciliationError(
        "INVALID_SETTLEMENT",
        `Settlement "${settlement.id}" references non-member parties.`,
        { tripId, detail: `settlementId=${settlement.id}` }
      );
    }

    if (settlement.status === "cancelled") {
      cancelledSettlementCount += 1;
      continue;
    }

    if (settlement.status === "disputed") {
      disputedSettlementCount += 1;
      continue;
    }

    if (settlement.status === "recorded") {
      unconfirmedSettlementCount += 1;
      continue;
    }

    if (settlement.status !== "confirmed") {
      throw new ReconciliationError(
        "INVALID_SETTLEMENT",
        `Settlement "${settlement.id}" has unrecognized status "${String(settlement.status)}".`,
        { tripId, detail: `settlementId=${settlement.id}` }
      );
    }

    confirmedSettlementCount += 1;
    sender.confirmedSettlementPaidMinor = addSafeInt(
      sender.confirmedSettlementPaidMinor,
      settlement.amountMinor,
      { tripId, userId: settlement.fromUserId },
      "Confirmed settlement paid"
    );
    receiver.confirmedSettlementReceivedMinor = addSafeInt(
      receiver.confirmedSettlementReceivedMinor,
      settlement.amountMinor,
      { tripId, userId: settlement.toUserId },
      "Confirmed settlement received"
    );
  }

  let totalPaidMinor = 0;
  let totalAssignedShareMinor = 0;
  let sumExpenseNetMinor = 0;
  let sumOfNetBalancesMinor = 0;
  let totalOutstandingMinor = 0;
  let oweCount = 0;
  let receiveCount = 0;
  let settledCount = 0;

  const memberBalances: MemberBalanceRecord[] = [];

  for (const [userId, rec] of memberMap.entries()) {
    const expenseNetMinor = rec.totalPaidMinor - rec.totalShareMinor;
    const netMinor =
      expenseNetMinor + rec.confirmedSettlementPaidMinor - rec.confirmedSettlementReceivedMinor;

    const status: MemberBalanceStatus =
      netMinor < 0 ? "owes" : netMinor > 0 ? "receives" : "settled";

    const hasActivity =
      rec.hasExpenseParticipation ||
      rec.confirmedSettlementPaidMinor > 0 ||
      rec.confirmedSettlementReceivedMinor > 0;

    if (status === "owes") oweCount += 1;
    else if (status === "receives") receiveCount += 1;
    else settledCount += 1;

    if (netMinor > 0) {
      totalOutstandingMinor = addSafeInt(
        totalOutstandingMinor,
        netMinor,
        { tripId, currency: normalizedBaseCurrency, userId },
        "Total outstanding minor"
      );
    }

    totalPaidMinor = addSafeInt(
      totalPaidMinor,
      rec.totalPaidMinor,
      { tripId, currency: normalizedBaseCurrency, userId },
      "Trip paid total"
    );
    totalAssignedShareMinor = addSafeInt(
      totalAssignedShareMinor,
      rec.totalShareMinor,
      { tripId, currency: normalizedBaseCurrency, userId },
      "Trip assigned share total"
    );
    sumExpenseNetMinor = addSafeInt(
      sumExpenseNetMinor,
      expenseNetMinor,
      { tripId, currency: normalizedBaseCurrency },
      "Sum of expense net balances"
    );
    sumOfNetBalancesMinor = addSafeInt(
      sumOfNetBalancesMinor,
      netMinor,
      { tripId, currency: normalizedBaseCurrency },
      "Sum of net balances"
    );

    memberBalances.push({
      userId,
      membershipStatus: rec.membershipStatus,
      periodCount: rec.periodCount,
      totalPaidMinor: rec.totalPaidMinor,
      totalShareMinor: rec.totalShareMinor,
      expenseNetMinor,
      confirmedSettlementPaidMinor: rec.confirmedSettlementPaidMinor,
      confirmedSettlementReceivedMinor: rec.confirmedSettlementReceivedMinor,
      netMinor,
      status,
      hasActivity,
      paidExpenses: rec.paidExpenses,
      assignedShares: rec.assignedShares,
    });
  }

  // Critical financial reconciliation assertions
  if (totalPaidMinor !== totalSpentMinor || totalAssignedShareMinor !== totalSpentMinor) {
    throw new ReconciliationError(
      "TOTAL_MISMATCH",
      `Trip paid (${totalPaidMinor}) / share (${totalAssignedShareMinor}) totals do not reconcile with total spend (${totalSpentMinor}).`,
      {
        tripId,
        currency: normalizedBaseCurrency,
        expectedMinor: totalSpentMinor,
        actualMinor: totalAssignedShareMinor,
        detail: `totalPaidMinor=${totalPaidMinor}, totalAssignedShareMinor=${totalAssignedShareMinor}`,
      }
    );
  }

  if (sumExpenseNetMinor !== 0 || sumOfNetBalancesMinor !== 0) {
    throw new ReconciliationError(
      "NET_BALANCE_NON_ZERO",
      `Trip balances failed zero-sum reconciliation (sum=${sumOfNetBalancesMinor}).`,
      {
        tripId,
        currency: normalizedBaseCurrency,
        expectedMinor: 0,
        actualMinor: sumOfNetBalancesMinor,
      }
    );
  }

  // Deterministic ordering: creditors first (largest receivable), then settled, then debtors, tie-broken by userId
  memberBalances.sort((a, b) => {
    if (b.netMinor !== a.netMinor) return b.netMinor - a.netMinor;
    if (b.totalPaidMinor !== a.totalPaidMinor) return b.totalPaidMinor - a.totalPaidMinor;
    return compareUserIds(a.userId, b.userId);
  });

  return {
    tripId,
    currency: normalizedBaseCurrency,
    totalSpentMinor,
    totalPaidMinor,
    totalAssignedShareMinor,
    totalOutstandingMinor,
    activeExpenseCount,
    excludedVoidedCount,
    confirmedSettlementCount,
    unconfirmedSettlementCount,
    disputedSettlementCount,
    cancelledSettlementCount,
    oweCount,
    receiveCount,
    settledCount,
    sumOfNetBalancesMinor,
    isReconciled: true,
    memberBalances,
  };
}

/**
 * Computes and reconciles balances independently per currency when a dataset spans
 * multiple currencies. Never adds distinct currencies together.
 */
export function calculateMultiCurrencyTripBalances(input: {
  tripId: string;
  fallbackCurrency: string;
  members: ReadonlyArray<BalanceMemberInput>;
  expenses: ReadonlyArray<BalanceExpenseInput>;
  splits: ReadonlyArray<BalanceSplitInput>;
  settlements?: ReadonlyArray<BalanceSettlementInput>;
  /**
   * When false, skips allocating per-expense `paidExpenses` and `assignedShares`
   * breakdown arrays (e.g., for analytics aggregation), cutting peak heap allocations
   * dramatically on large ledgers while preserving all totals and invariants.
   */
  includeBreakdown?: boolean;
}): Record<string, TripBalanceSummary> {
  const {
    tripId,
    fallbackCurrency,
    members,
    expenses,
    splits,
    settlements = [],
    includeBreakdown = true,
  } = input;
  const currencySet = new Set<string>();

  for (const e of expenses) {
    if (e.status === "active") {
      currencySet.add(normalizeCurrencyCode(e.currency, tripId, e.id));
    }
  }
  for (const s of settlements) {
    if (s.status === "confirmed") {
      currencySet.add(normalizeCurrencyCode(s.currency, tripId));
    }
  }

  if (currencySet.size === 0) {
    const base = normalizeCurrencyCode(fallbackCurrency, tripId);
    return {
      [base]: calculateTripBalances({
        tripId,
        baseCurrency: base,
        members,
        expenses,
        splits,
        settlements,
        includeBreakdown,
      }),
    };
  }

  const results: Record<string, TripBalanceSummary> = {};
  const sortedCurrencies = [...currencySet].sort(compareUserIds);

  for (const currency of sortedCurrencies) {
    const currencyExpenses = expenses.filter(
      (e) => e.status === "voided" || e.currency.trim().toUpperCase() === currency
    );
    const expenseIds = new Set(currencyExpenses.map((e) => e.id));
    const currencySplits = splits.filter((sp) => expenseIds.has(sp.expenseId));
    const currencySettlements = settlements.filter(
      (st) => st.currency.trim().toUpperCase() === currency
    );

    results[currency] = calculateTripBalances({
      tripId,
      baseCurrency: currency,
      members,
      expenses: currencyExpenses,
      splits: currencySplits,
      settlements: currencySettlements,
      includeBreakdown,
    });
  }

  return results;
}
