"use server";

import { revalidatePath } from "next/cache";
import { mapDatabaseError } from "@/lib/errors/db-error";
import type { ActionResult } from "@/services/auth.service";
import {
  createExpenseService,
  updateExpenseService,
  voidExpenseService,
} from "@/services/expenses.service";
import type { ExpenseCategory, SplitType } from "@/types";

export async function createExpenseAction(input: {
  tripId: string;
  title: string;
  description?: string;
  category: ExpenseCategory;
  amountMinor: number;
  currency: string;
  paidBy: string;
  expenseDate: string;
  splitType: SplitType;
  isFixedCost?: boolean;
  notes?: string;
  participantIds: string[];
  exactAllocations?: Array<{ userId: string; shareMinor: number }>;
  overrideUserIds?: string[];
  overrideReason?: string | null;
}): Promise<ActionResult<{ expenseId: string }>> {
  try {
    const result = await createExpenseService(input);
    revalidatePath(`/trips/${input.tripId}/expenses`);
    revalidatePath(`/trips/${input.tripId}/balances`);
    revalidatePath(`/trips/${input.tripId}/settlements`);
    revalidatePath(`/trips/${input.tripId}/analytics`);
    revalidatePath(`/trips/${input.tripId}/overview`);
    return { ok: true, message: "Expense recorded with atomic splits.", data: result };
  } catch (err) {
    const mapped = mapDatabaseError(err, "Unable to save expense.");
    return { ok: false, message: mapped.message };
  }
}

export async function updateExpenseAction(input: {
  tripId: string;
  expenseId: string;
  expectedVersion: number;
  title: string;
  description?: string;
  category: ExpenseCategory;
  amountMinor: number;
  currency: string;
  paidBy: string;
  expenseDate: string;
  splitType: SplitType;
  isFixedCost?: boolean;
  notes?: string;
  participantIds: string[];
  exactAllocations?: Array<{ userId: string; shareMinor: number }>;
  overrideUserIds?: string[];
  overrideReason?: string | null;
}): Promise<ActionResult<{ newVersion: number }>> {
  try {
    const result = await updateExpenseService(input);
    revalidatePath(`/trips/${input.tripId}/expenses`);
    revalidatePath(`/trips/${input.tripId}/balances`);
    revalidatePath(`/trips/${input.tripId}/settlements`);
    revalidatePath(`/trips/${input.tripId}/analytics`);
    revalidatePath(`/trips/${input.tripId}/overview`);
    return { ok: true, message: "Expense and splits updated.", data: result };
  } catch (err) {
    const mapped = mapDatabaseError(err, "Unable to update expense.");
    return { ok: false, message: mapped.message };
  }
}

export async function voidExpenseAction(input: {
  tripId: string;
  expenseId: string;
  expectedVersion?: number | null;
}): Promise<ActionResult<{ newVersion: number }>> {
  try {
    const result = await voidExpenseService(input);
    revalidatePath(`/trips/${input.tripId}/expenses`);
    revalidatePath(`/trips/${input.tripId}/balances`);
    revalidatePath(`/trips/${input.tripId}/settlements`);
    revalidatePath(`/trips/${input.tripId}/analytics`);
    revalidatePath(`/trips/${input.tripId}/overview`);
    return {
      ok: true,
      message: "Expense voided and preserved in audit history.",
      data: result,
    };
  } catch (err) {
    const mapped = mapDatabaseError(err, "Unable to void expense.");
    return { ok: false, message: mapped.message };
  }
}
