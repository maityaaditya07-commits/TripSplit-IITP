import type { SplitType } from "@/types";

export interface SplitAllocation {
  userId: string;
  shareMinor: number;
}

export interface EqualSplitInput {
  amountMinor: number;
  participantIds: ReadonlyArray<string>;
}

export interface ExactSplitInput {
  amountMinor: number;
  allocations: ReadonlyArray<SplitAllocation>;
}

export interface SplitCalculationResult {
  splitType: SplitType;
  amountMinor: number;
  allocations: SplitAllocation[];
  remainderUnitsDistributed: number;
}

export class FinancialSplitError extends Error {
  public readonly code:
    | "INVALID_AMOUNT"
    | "EMPTY_PARTICIPANTS"
    | "DUPLICATE_PARTICIPANT"
    | "NEGATIVE_SHARE"
    | "SUM_MISMATCH";

  constructor(code: FinancialSplitError["code"], message: string) {
    super(message);
    this.name = "FinancialSplitError";
    this.code = code;
  }
}

function assertPositiveSafeMinor(amountMinor: number): void {
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
    throw new FinancialSplitError(
      "INVALID_AMOUNT",
      "Expense amount must be a positive integer in minor units."
    );
  }
}

/**
 * Deterministic Equal Split Engine (Pure Integer Arithmetic):
 *
 * 1. Validates positive safe-integer `amountMinor` and non-empty, duplicate-free `participantIds`.
 * 2. Sorts participant IDs canonically in ascending UTF-16 code-unit order (`a < b ? -1 : a > b ? 1 : 0`)
 *    so the allocation is 100% deterministic across UI previews and server persistence regardless of selection order.
 * 3. Computes `baseShare = Math.floor(amountMinor / n)` and `remainder = amountMinor % n`.
 * 4. Distributes 1 extra minor unit (`baseShare + 1`) to the first `remainder` participants in canonical order,
 *    and `baseShare` to the remaining `n - remainder` participants.
 *
 * Guarantee: `sum(shareMinor) === amountMinor`, `shareMinor >= 0`, zero floating-point operations.
 */
export function calculateEqualSplit(input: EqualSplitInput): SplitCalculationResult {
  assertPositiveSafeMinor(input.amountMinor);

  if (input.participantIds.length === 0) {
    throw new FinancialSplitError(
      "EMPTY_PARTICIPANTS",
      "Select at least one participant to split the expense."
    );
  }

  const seen = new Set<string>();
  for (const id of input.participantIds) {
    if (!id || typeof id !== "string") {
      throw new FinancialSplitError("EMPTY_PARTICIPANTS", "Invalid participant identifier.");
    }
    if (seen.has(id)) {
      throw new FinancialSplitError(
        "DUPLICATE_PARTICIPANT",
        "Duplicate participants are not allowed in an expense split."
      );
    }
    seen.add(id);
  }

  const sortedIds = [...input.participantIds].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const count = sortedIds.length;
  const remainder = input.amountMinor % count;
  const baseShare = (input.amountMinor - remainder) / count;

  const allocations: SplitAllocation[] = sortedIds.map((userId, index) => ({
    userId,
    shareMinor: index < remainder ? baseShare + 1 : baseShare,
  }));

  return {
    splitType: "equal",
    amountMinor: input.amountMinor,
    allocations,
    remainderUnitsDistributed: remainder,
  };
}

/**
 * Exact Split Engine (Pure Integer Arithmetic):
 *
 * Validates every participant share is a non-negative safe integer, zero duplicate participants exist,
 * and the exact sum of shares equals `amountMinor`. Zero-value shares (`0`) are permitted when a user
 * is explicitly listed with `0` allocation, provided total matches `amountMinor`.
 */
export function calculateExactSplit(input: ExactSplitInput): SplitCalculationResult {
  assertPositiveSafeMinor(input.amountMinor);

  if (input.allocations.length === 0) {
    throw new FinancialSplitError(
      "EMPTY_PARTICIPANTS",
      "Add at least one participant allocation for an exact split."
    );
  }

  const seen = new Set<string>();
  let totalAllocated = 0;

  const normalized: SplitAllocation[] = [];
  for (const entry of input.allocations) {
    if (!entry.userId) {
      throw new FinancialSplitError("EMPTY_PARTICIPANTS", "Invalid participant identifier.");
    }
    if (seen.has(entry.userId)) {
      throw new FinancialSplitError(
        "DUPLICATE_PARTICIPANT",
        "Duplicate participants are not allowed in an exact split."
      );
    }
    seen.add(entry.userId);

    if (!Number.isSafeInteger(entry.shareMinor) || entry.shareMinor < 0) {
      throw new FinancialSplitError(
        "NEGATIVE_SHARE",
        "Participant shares must be non-negative integer minor units."
      );
    }

    totalAllocated += entry.shareMinor;
    if (!Number.isSafeInteger(totalAllocated)) {
      throw new FinancialSplitError(
        "INVALID_AMOUNT",
        "Allocated shares exceed safe integer precision."
      );
    }

    normalized.push({
      userId: entry.userId,
      shareMinor: entry.shareMinor,
    });
  }

  if (totalAllocated !== input.amountMinor) {
    const diff = input.amountMinor - totalAllocated;
    throw new FinancialSplitError(
      "SUM_MISMATCH",
      diff > 0
        ? `Exact split is short by ${diff} minor units.`
        : `Exact split exceeds expense amount by ${Math.abs(diff)} minor units.`
    );
  }

  const sorted = [...normalized].sort((a, b) =>
    a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0
  );

  return {
    splitType: "exact",
    amountMinor: input.amountMinor,
    allocations: sorted,
    remainderUnitsDistributed: 0,
  };
}

/**
 * Unified entry point consumed by both UI preview and server persistence.
 */
export function calculateExpenseSplit(
  params:
    | { splitType: "equal"; amountMinor: number; participantIds: ReadonlyArray<string> }
    | { splitType: "exact"; amountMinor: number; allocations: ReadonlyArray<SplitAllocation> }
): SplitCalculationResult {
  if (params.splitType === "equal") {
    return calculateEqualSplit({
      amountMinor: params.amountMinor,
      participantIds: params.participantIds,
    });
  }
  return calculateExactSplit({
    amountMinor: params.amountMinor,
    allocations: params.allocations,
  });
}
