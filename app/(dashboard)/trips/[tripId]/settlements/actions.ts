"use server";

import { revalidatePath } from "next/cache";
import { mapDatabaseError } from "@/lib/errors/db-error";
import type { ActionResult } from "@/services/auth.service";
import {
  cancelSettlementService,
  confirmSettlementService,
  disputeSettlementService,
  recordSettlementService,
} from "@/services/settlements.service";

function revalidateFinancialTripPaths(tripId: string): void {
  revalidatePath(`/trips/${tripId}/settlements`);
  revalidatePath(`/trips/${tripId}/balances`);
  revalidatePath(`/trips/${tripId}/analytics`);
  revalidatePath(`/trips/${tripId}/overview`);
}

export async function recordSettlementAction(input: {
  tripId: string;
  toUserId: string;
  amountMinor: number;
  currency: string;
  notes?: string;
  settledAt?: string | null;
  idempotencyKey?: string | null;
}): Promise<ActionResult<{ settlementId: string }>> {
  try {
    const result = await recordSettlementService(input);
    revalidateFinancialTripPaths(input.tripId);
    return {
      ok: true,
      message: "Repayment reported. Balances stay unchanged until the receiver confirms receipt.",
      data: result,
    };
  } catch (err) {
    const mapped = mapDatabaseError(err, "Unable to record repayment.");
    return { ok: false, message: mapped.message };
  }
}

export async function confirmSettlementAction(input: {
  tripId: string;
  settlementId: string;
  expectedVersion?: number | null;
}): Promise<ActionResult<{ newVersion: number }>> {
  try {
    const result = await confirmSettlementService(input);
    revalidateFinancialTripPaths(input.tripId);
    return {
      ok: true,
      message: "Settlement receipt confirmed and reconciled into trip balances.",
      data: result,
    };
  } catch (err) {
    const mapped = mapDatabaseError(err, "Unable to confirm settlement receipt.");
    return { ok: false, message: mapped.message };
  }
}

export async function disputeSettlementAction(input: {
  tripId: string;
  settlementId: string;
  reason: string;
  expectedVersion?: number | null;
}): Promise<ActionResult<{ newVersion: number }>> {
  try {
    const result = await disputeSettlementService(input);
    revalidateFinancialTripPaths(input.tripId);
    return {
      ok: true,
      message: "Settlement marked as disputed; trip balances remain unchanged.",
      data: result,
    };
  } catch (err) {
    const mapped = mapDatabaseError(err, "Unable to dispute settlement.");
    return { ok: false, message: mapped.message };
  }
}

export async function cancelSettlementAction(input: {
  tripId: string;
  settlementId: string;
  expectedVersion?: number | null;
}): Promise<ActionResult<{ newVersion: number }>> {
  try {
    const result = await cancelSettlementService(input);
    revalidateFinancialTripPaths(input.tripId);
    return {
      ok: true,
      message: "Pending settlement cancelled and preserved in audit history.",
      data: result,
    };
  } catch (err) {
    const mapped = mapDatabaseError(err, "Unable to cancel settlement.");
    return { ok: false, message: mapped.message };
  }
}
