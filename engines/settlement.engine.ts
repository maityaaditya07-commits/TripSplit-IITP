import type { SettlementStatus, TripStatus } from "@/types";

export type SettlementTransitionAction = "confirm" | "dispute" | "cancel";

export type SettlementLifecycleErrorCode =
  | "ARCHIVED_TRIP"
  | "INVALID_AMOUNT"
  | "SAME_PARTY"
  | "CURRENCY_MISMATCH"
  | "INVALID_MEMBER"
  | "DIRECT_CONFIRM_FORBIDDEN"
  | "CROSS_TRIP_SETTLEMENT"
  | "UNAUTHORIZED_ACTOR"
  | "INVALID_STATUS_TRANSITION"
  | "INVALID_DISPUTE_REASON"
  | "VERSION_CONFLICT";

export class SettlementLifecycleError extends Error {
  public readonly code: SettlementLifecycleErrorCode;

  constructor(code: SettlementLifecycleErrorCode, message: string) {
    super(message);
    this.name = "SettlementLifecycleError";
    this.code = code;
  }
}

export interface SettlementCreationCheckInput {
  tripId: string;
  tripStatus: TripStatus;
  tripCurrency: string;
  memberIds: ReadonlySet<string>;
  fromUserId: string;
  toUserId: string;
  amountMinor: number;
  currency: string;
  requestedStatus?: string;
}

export interface SettlementTransitionCheckInput {
  tripId: string;
  tripStatus: TripStatus;
  settlementId: string;
  settlementTripId: string;
  fromUserId: string;
  toUserId: string;
  recordedBy: string;
  currentStatus: SettlementStatus;
  currentVersion: number;
  expectedVersion?: number | null;
  actorId: string;
  action: SettlementTransitionAction;
  disputeReason?: string;
}

/**
 * Pure domain guard for recording a repayment.
 * Enforces positive safe-integer minor units, distinct trip members, currency alignment,
 * non-archived trip, and strictly forbids bypassing the 'recorded' initial state.
 */
export function validateSettlementCreationPolicy(input: SettlementCreationCheckInput): void {
  if (input.tripStatus === "archived") {
    throw new SettlementLifecycleError(
      "ARCHIVED_TRIP",
      "Archived trips cannot record new settlements."
    );
  }

  if (input.requestedStatus && input.requestedStatus !== "recorded") {
    throw new SettlementLifecycleError(
      "DIRECT_CONFIRM_FORBIDDEN",
      "New settlements must start in 'recorded' status until confirmed by the receiver."
    );
  }

  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) {
    throw new SettlementLifecycleError(
      "INVALID_AMOUNT",
      "Settlement amount must be a positive integer in minor units."
    );
  }

  if (!input.memberIds.has(input.fromUserId) || !input.memberIds.has(input.toUserId)) {
    throw new SettlementLifecycleError(
      "INVALID_MEMBER",
      "Both payer and receiver must belong to this trip."
    );
  }

  if (input.fromUserId === input.toUserId) {
    throw new SettlementLifecycleError("SAME_PARTY", "Payer and receiver cannot be the same user.");
  }

  const normalizedCurrency = input.currency.trim().toUpperCase();
  const normalizedTripCurrency = input.tripCurrency.trim().toUpperCase();
  if (normalizedCurrency !== normalizedTripCurrency) {
    throw new SettlementLifecycleError(
      "CURRENCY_MISMATCH",
      `Settlement currency ${normalizedCurrency} must match trip currency ${normalizedTripCurrency}.`
    );
  }
}

/**
 * Pure state machine validator for settlement lifecycle transitions:
 *   recorded -> confirmed (receiver only)
 *   recorded -> disputed  (receiver only, reason required)
 *   recorded -> cancelled (payer/creator only)
 * All other transitions (including duplicate confirmation or reversing confirmed/disputed) are rejected.
 */
export function assertSettlementTransitionPolicy(
  input: SettlementTransitionCheckInput
): SettlementStatus {
  if (input.settlementTripId !== input.tripId) {
    throw new SettlementLifecycleError(
      "CROSS_TRIP_SETTLEMENT",
      "Settlement does not belong to the requested trip."
    );
  }

  if (input.tripStatus === "archived") {
    throw new SettlementLifecycleError(
      "ARCHIVED_TRIP",
      "Archived trips are read-only and cannot change settlement states."
    );
  }

  if (
    input.expectedVersion !== null &&
    input.expectedVersion !== undefined &&
    input.expectedVersion !== input.currentVersion
  ) {
    throw new SettlementLifecycleError(
      "VERSION_CONFLICT",
      "This settlement was modified concurrently. Refresh and try again."
    );
  }

  if (input.currentStatus !== "recorded") {
    throw new SettlementLifecycleError(
      "INVALID_STATUS_TRANSITION",
      `Cannot ${input.action} a settlement with status '${input.currentStatus}'.`
    );
  }

  if (input.action === "confirm") {
    if (input.actorId !== input.toUserId) {
      throw new SettlementLifecycleError(
        "UNAUTHORIZED_ACTOR",
        "Only the intended receiver may confirm receipt of a settlement."
      );
    }
    return "confirmed";
  }

  if (input.action === "dispute") {
    if (input.actorId !== input.toUserId) {
      throw new SettlementLifecycleError(
        "UNAUTHORIZED_ACTOR",
        "Only the intended receiver may dispute a settlement."
      );
    }
    const cleanReason = (input.disputeReason ?? "").trim();
    if (cleanReason.length < 3 || cleanReason.length > 500) {
      throw new SettlementLifecycleError(
        "INVALID_DISPUTE_REASON",
        "Dispute reason must be between 3 and 500 characters."
      );
    }
    return "disputed";
  }

  // cancel
  if (input.actorId !== input.fromUserId && input.actorId !== input.recordedBy) {
    throw new SettlementLifecycleError(
      "UNAUTHORIZED_ACTOR",
      "Only the settlement payer or creator may cancel a recorded settlement."
    );
  }
  return "cancelled";
}
