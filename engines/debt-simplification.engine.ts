export interface NetBalanceNode {
  userId: string;
  netMinor: number;
}

export interface SuggestedRepaymentTransfer {
  fromUserId: string;
  toUserId: string;
  amountMinor: number;
}

export interface DebtSimplificationResult {
  currency: string;
  transfers: SuggestedRepaymentTransfer[];
  transferCount: number;
  totalTransferMinor: number;
  totalOutstandingDebtMinor: number;
  totalOutstandingCreditMinor: number;
  isFullyReconciled: boolean;
  algorithmNote: string;
}

export class DebtSimplificationError extends Error {
  public readonly code:
    | "INVALID_USER_ID"
    | "DUPLICATE_USER"
    | "INVALID_NET_AMOUNT"
    | "NON_ZERO_SUM_BALANCES"
    | "INTERNAL_INVARIANT_FAILURE";

  constructor(code: DebtSimplificationError["code"], message: string) {
    super(message);
    this.name = "DebtSimplificationError";
    this.code = code;
  }
}

function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Deterministic Greedy Debtor-Creditor Debt Simplification Engine (Integer Minor Units):
 *
 * 1. Validates duplicate-free participants, safe-integer `netMinor` values, and exact zero-sum (`sum(netMinor) === 0`).
 * 2. Splits participants into debtors (`netMinor < 0`) and creditors (`netMinor > 0`).
 * 3. Deterministically orders debtors by largest debt descending (tie-broken by `userId` ascending),
 *    and creditors by largest credit descending (tie-broken by `userId` ascending).
 * 4. Matches pointers greedily, transferring `min(debt, credit)` at each step until all debts/credits reach 0.
 *
 * Mathematical qualification:
 * This greedy two-pointer matching produces <= N - 1 simplified transfers in O(N log N) time
 * with strict determinism and zero cycles, self-transfers, zero transfers, or negative transfers.
 * Because global minimum transaction count is NP-complete for arbitrary zero-sum subsets, greedy matching
 * simplifies repayments substantially without claiming the absolute theoretical minimum on every graph.
 */
export function simplifyDebts(
  balances: ReadonlyArray<NetBalanceNode>,
  currency: string = "INR"
): DebtSimplificationResult {
  const seenUsers = new Set<string>();
  let netSum = 0;
  let totalOutstandingDebtMinor = 0;
  let totalOutstandingCreditMinor = 0;

  const debtors: Array<{ userId: string; remainingMinor: number }> = [];
  const creditors: Array<{ userId: string; remainingMinor: number }> = [];

  for (const node of balances) {
    if (!node.userId || typeof node.userId !== "string") {
      throw new DebtSimplificationError(
        "INVALID_USER_ID",
        "Each balance node must have a valid userId."
      );
    }
    if (seenUsers.has(node.userId)) {
      throw new DebtSimplificationError(
        "DUPLICATE_USER",
        `Duplicate userId "${node.userId}" supplied to debt simplification engine.`
      );
    }
    seenUsers.add(node.userId);

    if (!Number.isSafeInteger(node.netMinor)) {
      throw new DebtSimplificationError(
        "INVALID_NET_AMOUNT",
        `Net balance for "${node.userId}" must be a safe integer in minor units.`
      );
    }

    netSum += node.netMinor;
    if (!Number.isSafeInteger(netSum)) {
      throw new DebtSimplificationError(
        "INVALID_NET_AMOUNT",
        "Sum of net balances exceeded safe integer precision."
      );
    }

    if (node.netMinor < 0) {
      const debt = -node.netMinor;
      totalOutstandingDebtMinor += debt;
      if (!Number.isSafeInteger(totalOutstandingDebtMinor)) {
        throw new DebtSimplificationError(
          "INVALID_NET_AMOUNT",
          "Total outstanding debt exceeded safe integer precision."
        );
      }
      debtors.push({ userId: node.userId, remainingMinor: debt });
    } else if (node.netMinor > 0) {
      totalOutstandingCreditMinor += node.netMinor;
      if (!Number.isSafeInteger(totalOutstandingCreditMinor)) {
        throw new DebtSimplificationError(
          "INVALID_NET_AMOUNT",
          "Total outstanding credit exceeded safe integer precision."
        );
      }
      creditors.push({ userId: node.userId, remainingMinor: node.netMinor });
    }
  }

  if (netSum !== 0 || totalOutstandingDebtMinor !== totalOutstandingCreditMinor) {
    throw new DebtSimplificationError(
      "NON_ZERO_SUM_BALANCES",
      `Cannot simplify un-reconciled balances: sum(netMinor) = ${netSum} (expected 0).`
    );
  }

  // Canonical deterministic ordering
  debtors.sort((a, b) => {
    if (b.remainingMinor !== a.remainingMinor) return b.remainingMinor - a.remainingMinor;
    return compareIds(a.userId, b.userId);
  });
  creditors.sort((a, b) => {
    if (b.remainingMinor !== a.remainingMinor) return b.remainingMinor - a.remainingMinor;
    return compareIds(a.userId, b.userId);
  });

  const transfers: SuggestedRepaymentTransfer[] = [];
  let totalTransferMinor = 0;

  let dIdx = 0;
  let cIdx = 0;

  while (dIdx < debtors.length && cIdx < creditors.length) {
    const debtor = debtors[dIdx]!;
    const creditor = creditors[cIdx]!;

    const transferMinor = Math.min(debtor.remainingMinor, creditor.remainingMinor);
    if (!Number.isSafeInteger(transferMinor) || transferMinor <= 0) {
      throw new DebtSimplificationError(
        "INTERNAL_INVARIANT_FAILURE",
        "Encountered non-positive transfer during debt simplification."
      );
    }
    if (debtor.userId === creditor.userId) {
      throw new DebtSimplificationError(
        "INTERNAL_INVARIANT_FAILURE",
        "Encountered self-transfer during debt simplification."
      );
    }

    transfers.push({
      fromUserId: debtor.userId,
      toUserId: creditor.userId,
      amountMinor: transferMinor,
    });

    totalTransferMinor += transferMinor;
    debtor.remainingMinor -= transferMinor;
    creditor.remainingMinor -= transferMinor;

    if (debtor.remainingMinor === 0) dIdx += 1;
    if (creditor.remainingMinor === 0) cIdx += 1;
  }

  const allDebtorsSettled = debtors.every((d) => d.remainingMinor === 0);
  const allCreditorsSettled = creditors.every((c) => c.remainingMinor === 0);
  const isFullyReconciled =
    allDebtorsSettled &&
    allCreditorsSettled &&
    totalTransferMinor === totalOutstandingDebtMinor &&
    totalTransferMinor === totalOutstandingCreditMinor;

  if (!isFullyReconciled) {
    throw new DebtSimplificationError(
      "INTERNAL_INVARIANT_FAILURE",
      "Generated repayment suggestions failed full reconciliation verification."
    );
  }

  return {
    currency: currency.toUpperCase(),
    transfers,
    transferCount: transfers.length,
    totalTransferMinor,
    totalOutstandingDebtMinor,
    totalOutstandingCreditMinor,
    isFullyReconciled,
    algorithmNote:
      "Generated via deterministic greedy debtor-creditor matching to simplify repayments without changing actual ledger balances.",
  };
}
