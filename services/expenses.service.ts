import { calculateExpenseSplit, FinancialSplitError } from "@/engines/expense-split.engine";
import {
  isUserEligibleInPeriods,
  type MembershipPeriodRecord,
} from "@/engines/membership-eligibility";
import { requireTripMembership } from "@/lib/auth/authorization";
import { AppError, mapDatabaseError } from "@/lib/errors/db-error";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  createExpenseSchema,
  expenseFilterSchema,
  updateExpenseSchema,
  voidExpenseSchema,
  type CreateExpenseInput,
  type ExpenseFilterInput,
  type UpdateExpenseInput,
} from "@/lib/validations/expenses";
import type { ExpenseCategory, MemberRole, SplitType, TripStatus } from "@/types";

export interface ExpenseSplitDetail {
  id: string;
  userId: string;
  fullName: string;
  shareMinor: number;
  isAdminOverride: boolean;
}

export interface ExpenseListItem {
  id: string;
  tripId: string;
  title: string;
  description: string;
  category: ExpenseCategory;
  amountMinor: number;
  currency: string;
  paidBy: string;
  paidByName: string;
  expenseDate: string;
  splitType: SplitType;
  isFixedCost: boolean;
  notes: string;
  version: number;
  status: "active" | "voided";
  eligibilityOverrideReason: string | null;
  createdBy: string;
  voidedAt: string | null;
  createdAt: string;
  splits: ExpenseSplitDetail[];
}

export interface ExpenseMemberOption {
  userId: string;
  fullName: string;
  role: MemberRole;
  status: "active" | "left";
  periods: MembershipPeriodRecord[];
}

export interface TripExpensesWorkspaceData {
  tripId: string;
  tripName: string;
  baseCurrency: string;
  startDate: string;
  endDate: string;
  tripStatus: TripStatus;
  currentUserId: string;
  currentUserRole: MemberRole;
  canCreateExpense: boolean;
  totalActiveMinor: number;
  activeExpenseCount: number;
  filteredTotalCount: number;
  page: number;
  pageSize: number;
  members: ExpenseMemberOption[];
  expenses: ExpenseListItem[];
}

function escapePostgrestIlike(input: string): string {
  return input.replace(/[%_,()]/g, (ch) => `\\${ch}`);
}

export async function getTripExpensesWorkspaceService(
  tripId: string,
  rawFilters: Partial<ExpenseFilterInput> = {}
): Promise<TripExpensesWorkspaceData> {
  const auth = await requireTripMembership(tripId);
  const filters = expenseFilterSchema.parse(rawFilters);
  const supabase = await createSupabaseServerClient();

  const [
    { data: tripRow, error: tripErr },
    { data: memberRows, error: memErr },
    { data: periodRows, error: periodErr },
    { data: allActiveTotals, error: totalsErr },
  ] = await Promise.all([
    supabase
      .from("trips")
      .select("id, name, base_currency, start_date, end_date, status")
      .eq("id", tripId)
      .maybeSingle(),
    supabase
      .from("trip_members")
      .select("user_id, role, status")
      .eq("trip_id", tripId)
      .order("joined_at", { ascending: true }),
    supabase
      .from("membership_periods")
      .select("trip_id, user_id, joined_at, left_at")
      .eq("trip_id", tripId)
      .order("joined_at", { ascending: true }),
    supabase.from("expenses").select("amount_minor").eq("trip_id", tripId).eq("status", "active"),
  ]);

  if (tripErr) throw mapDatabaseError(tripErr, "Unable to load trip details.");
  if (!tripRow) throw new AppError("NOT_FOUND", "Trip not found.", 404);
  if (memErr) throw mapDatabaseError(memErr, "Unable to load trip members.");
  if (periodErr) throw mapDatabaseError(periodErr, "Unable to load membership history.");
  if (totalsErr) throw mapDatabaseError(totalsErr, "Unable to load expense totals.");

  const memberIds = Array.from(new Set((memberRows ?? []).map((m) => m.user_id)));
  const profilesMap = new Map<string, string>();
  if (memberIds.length > 0) {
    const { data: profiles } = await supabase
      .from("profiles")
      .select("id, full_name")
      .in("id", memberIds);

    for (const p of profiles ?? []) {
      profilesMap.set(p.id, p.full_name || "Trip Member");
    }
  }

  const periodsByUser = new Map<string, MembershipPeriodRecord[]>();
  for (const p of periodRows ?? []) {
    const list = periodsByUser.get(p.user_id) ?? [];
    list.push({
      tripId: p.trip_id,
      userId: p.user_id,
      joinedAt: p.joined_at,
      leftAt: p.left_at,
    });
    periodsByUser.set(p.user_id, list);
  }

  const members: ExpenseMemberOption[] = (memberRows ?? []).map((m) => ({
    userId: m.user_id,
    fullName: profilesMap.get(m.user_id) ?? "Trip Member",
    role: m.role,
    status: m.status,
    periods: periodsByUser.get(m.user_id) ?? [],
  }));

  // Optional participant filter: narrow down expense IDs for this trip first
  let participantExpenseIds: string[] | null = null;
  if (filters.participantId) {
    const { data: splitMatches, error: splitMatchErr } = await supabase
      .from("expense_splits")
      .select("expense_id")
      .eq("trip_id", tripId)
      .eq("user_id", filters.participantId);

    if (splitMatchErr) {
      throw mapDatabaseError(splitMatchErr, "Unable to filter expenses by participant.");
    }
    participantExpenseIds = Array.from(new Set((splitMatches ?? []).map((s) => s.expense_id)));
  }

  let expenseRows: Array<{
    id: string;
    trip_id: string;
    title: string;
    description: string;
    category: ExpenseCategory;
    amount_minor: number;
    currency: string;
    paid_by: string;
    expense_date: string;
    split_type: SplitType;
    is_fixed_cost: boolean;
    notes: string;
    version: number;
    status: "active" | "voided";
    eligibility_override_reason: string | null;
    created_by: string;
    voided_at: string | null;
    created_at: string;
  }> = [];
  let filteredTotalCount = 0;

  if (participantExpenseIds === null || participantExpenseIds.length > 0) {
    let query = supabase
      .from("expenses")
      .select(
        "id, trip_id, title, description, category, amount_minor, currency, paid_by, expense_date, split_type, is_fixed_cost, notes, version, status, eligibility_override_reason, created_by, voided_at, created_at",
        { count: "exact" }
      )
      .eq("trip_id", tripId);

    if (!filters.includeVoided) {
      query = query.eq("status", "active");
    }
    if (filters.category) {
      query = query.eq("category", filters.category);
    }
    if (filters.paidBy) {
      query = query.eq("paid_by", filters.paidBy);
    }
    if (filters.fromDate) {
      query = query.gte("expense_date", `${filters.fromDate}T00:00:00Z`);
    }
    if (filters.toDate) {
      query = query.lte("expense_date", `${filters.toDate}T23:59:59.999Z`);
    }
    if (filters.minMinor !== undefined) {
      query = query.gte("amount_minor", filters.minMinor);
    }
    if (filters.maxMinor !== undefined) {
      query = query.lte("amount_minor", filters.maxMinor);
    }
    if (filters.search) {
      const safePattern = `%${escapePostgrestIlike(filters.search)}%`;
      query = query.or(`title.ilike.${safePattern},description.ilike.${safePattern}`);
    }
    if (participantExpenseIds !== null) {
      query = query.in("id", participantExpenseIds);
    }

    const fromIdx = (filters.page - 1) * filters.pageSize;
    const toIdx = fromIdx + filters.pageSize - 1;

    const {
      data: rows,
      count,
      error: expErr,
    } = await query
      .order("expense_date", { ascending: false })
      .order("created_at", { ascending: false })
      .range(fromIdx, toIdx);

    if (expErr) {
      throw mapDatabaseError(expErr, "Unable to load trip expenses.");
    }

    expenseRows = rows ?? [];
    filteredTotalCount = count ?? 0;
  }

  // Batch-load splits for the page's expenses (zero N+1 queries)
  const pageExpenseIds = expenseRows.map((e) => e.id);
  const splitsByExpense = new Map<string, ExpenseSplitDetail[]>();
  if (pageExpenseIds.length > 0) {
    const { data: splitRows, error: splitsErr } = await supabase
      .from("expense_splits")
      .select("id, expense_id, user_id, share_minor, is_admin_override")
      .in("expense_id", pageExpenseIds);

    if (splitsErr) {
      throw mapDatabaseError(splitsErr, "Unable to load expense splits.");
    }

    for (const s of splitRows ?? []) {
      const list = splitsByExpense.get(s.expense_id) ?? [];
      list.push({
        id: s.id,
        userId: s.user_id,
        fullName: profilesMap.get(s.user_id) ?? "Trip Member",
        shareMinor: Number(s.share_minor),
        isAdminOverride: s.is_admin_override,
      });
      splitsByExpense.set(s.expense_id, list);
    }
  }

  const totalActiveMinor = (allActiveTotals ?? []).reduce(
    (sum, row) => sum + Number(row.amount_minor),
    0
  );

  return {
    tripId: tripRow.id,
    tripName: tripRow.name,
    baseCurrency: tripRow.base_currency,
    startDate: tripRow.start_date,
    endDate: tripRow.end_date,
    tripStatus: tripRow.status,
    currentUserId: auth.user.id,
    currentUserRole: auth.role,
    canCreateExpense: auth.status === "active" && tripRow.status !== "archived",
    totalActiveMinor,
    activeExpenseCount: (allActiveTotals ?? []).length,
    filteredTotalCount,
    page: filters.page,
    pageSize: filters.pageSize,
    members,
    expenses: expenseRows.map((row) => ({
      id: row.id,
      tripId: row.trip_id,
      title: row.title,
      description: row.description,
      category: row.category,
      amountMinor: Number(row.amount_minor),
      currency: row.currency,
      paidBy: row.paid_by,
      paidByName: profilesMap.get(row.paid_by) ?? "Trip Member",
      expenseDate: row.expense_date,
      splitType: row.split_type,
      isFixedCost: row.is_fixed_cost,
      notes: row.notes,
      version: row.version,
      status: row.status,
      eligibilityOverrideReason: row.eligibility_override_reason,
      createdBy: row.created_by,
      voidedAt: row.voided_at,
      createdAt: row.created_at,
      splits: (splitsByExpense.get(row.id) ?? []).sort((a, b) =>
        a.fullName.localeCompare(b.fullName)
      ),
    })),
  };
}

async function prepareValidatedExpenseSplits(params: {
  tripId: string;
  callerRole: MemberRole;
  amountMinor: number;
  currency: string;
  paidBy: string;
  expenseDate: string;
  splitType: SplitType;
  participantIds: string[];
  exactAllocations: Array<{ userId: string; shareMinor: number }>;
  overrideUserIds: string[];
  overrideReason: string | null;
}) {
  const supabase = await createSupabaseServerClient();

  const [
    { data: tripRow, error: tripErr },
    { data: memberRows, error: memErr },
    { data: periodRows, error: periodErr },
  ] = await Promise.all([
    supabase.from("trips").select("base_currency, status").eq("id", params.tripId).maybeSingle(),
    supabase.from("trip_members").select("user_id").eq("trip_id", params.tripId),
    supabase
      .from("membership_periods")
      .select("trip_id, user_id, joined_at, left_at")
      .eq("trip_id", params.tripId),
  ]);

  if (tripErr) throw mapDatabaseError(tripErr, "Unable to verify trip.");
  if (!tripRow) throw new AppError("NOT_FOUND", "Trip not found.", 404);
  if (tripRow.status === "archived") {
    throw new AppError("FORBIDDEN", "Archived trips are read-only.", 403);
  }
  if (params.currency !== tripRow.base_currency) {
    throw new AppError(
      "VALIDATION_ERROR",
      `Expenses must use the trip base currency (${tripRow.base_currency}).`,
      400
    );
  }
  if (memErr) throw mapDatabaseError(memErr, "Unable to verify trip members.");
  if (periodErr) throw mapDatabaseError(periodErr, "Unable to verify membership history.");

  const validMemberSet = new Set((memberRows ?? []).map((m) => m.user_id));
  if (!validMemberSet.has(params.paidBy)) {
    throw new AppError("VALIDATION_ERROR", "Selected payer is not a member of this trip.", 400);
  }

  for (const participantId of params.participantIds) {
    if (!validMemberSet.has(participantId)) {
      throw new AppError("VALIDATION_ERROR", "All participants must belong to this trip.", 400);
    }
  }

  const periods: MembershipPeriodRecord[] = (periodRows ?? []).map((p) => ({
    tripId: p.trip_id,
    userId: p.user_id,
    joinedAt: p.joined_at,
    leftAt: p.left_at,
  }));

  const overrideSet = new Set(params.overrideUserIds);
  if (overrideSet.size > 0) {
    if (params.callerRole !== "admin") {
      throw new AppError(
        "FORBIDDEN",
        "Only Trip Administrators can override membership eligibility.",
        403
      );
    }
    if (!params.overrideReason) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Provide an explicit audit reason when overriding membership eligibility.",
        400
      );
    }
  }

  for (const participantId of params.participantIds) {
    const eligible = isUserEligibleInPeriods(
      periods,
      params.tripId,
      participantId,
      params.expenseDate
    );
    if (!eligible && !overrideSet.has(participantId)) {
      throw new AppError(
        "VALIDATION_ERROR",
        "One or more selected participants were not active members at the expense timestamp.",
        400
      );
    }
  }

  try {
    const splitResult =
      params.splitType === "equal"
        ? calculateExpenseSplit({
            splitType: "equal",
            amountMinor: params.amountMinor,
            participantIds: params.participantIds,
          })
        : calculateExpenseSplit({
            splitType: "exact",
            amountMinor: params.amountMinor,
            allocations: params.exactAllocations.filter((a) =>
              params.participantIds.includes(a.userId)
            ),
          });

    if (
      params.splitType === "exact" &&
      splitResult.allocations.length !== params.participantIds.length
    ) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Exact allocations must match the selected participants.",
        400
      );
    }

    return splitResult.allocations.map((alloc) => ({
      user_id: alloc.userId,
      share_minor: alloc.shareMinor,
      is_admin_override:
        !isUserEligibleInPeriods(periods, params.tripId, alloc.userId, params.expenseDate) &&
        overrideSet.has(alloc.userId),
    }));
  } catch (err) {
    if (err instanceof FinancialSplitError) {
      throw new AppError("VALIDATION_ERROR", err.message, 400);
    }
    throw err;
  }
}

export async function createExpenseService(
  input: CreateExpenseInput | Record<string, unknown>
): Promise<{ expenseId: string }> {
  const parsed = createExpenseSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid expense details.",
      400
    );
  }

  const auth = await requireTripMembership(parsed.data.tripId, { requireActive: true });
  const rpcSplits = await prepareValidatedExpenseSplits({
    tripId: parsed.data.tripId,
    callerRole: auth.role,
    amountMinor: parsed.data.amountMinor,
    currency: parsed.data.currency,
    paidBy: parsed.data.paidBy,
    expenseDate: parsed.data.expenseDate,
    splitType: parsed.data.splitType,
    participantIds: parsed.data.participantIds,
    exactAllocations: parsed.data.exactAllocations,
    overrideUserIds: parsed.data.overrideUserIds,
    overrideReason: parsed.data.overrideReason,
  });

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("create_expense_with_splits", {
    p_trip_id: parsed.data.tripId,
    p_title: parsed.data.title,
    p_description: parsed.data.description,
    p_category: parsed.data.category,
    p_amount_minor: parsed.data.amountMinor,
    p_currency: parsed.data.currency,
    p_paid_by: parsed.data.paidBy,
    p_expense_date: parsed.data.expenseDate,
    p_split_type: parsed.data.splitType,
    p_is_fixed_cost: parsed.data.isFixedCost,
    p_notes: parsed.data.notes,
    p_override_reason: parsed.data.overrideReason,
    p_splits: rpcSplits,
  });

  if (error || !data) {
    throw mapDatabaseError(error, "Unable to save expense.");
  }

  return { expenseId: data };
}

export async function updateExpenseService(
  input: UpdateExpenseInput | Record<string, unknown>
): Promise<{ newVersion: number }> {
  const parsed = updateExpenseSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid expense update.",
      400
    );
  }

  const auth = await requireTripMembership(parsed.data.tripId, { requireActive: true });
  const supabase = await createSupabaseServerClient();

  const { data: existing, error: existingErr } = await supabase
    .from("expenses")
    .select("created_by, status")
    .eq("id", parsed.data.expenseId)
    .eq("trip_id", parsed.data.tripId)
    .maybeSingle();

  if (existingErr) throw mapDatabaseError(existingErr, "Unable to load expense.");
  if (!existing) throw new AppError("NOT_FOUND", "Expense not found.", 404);
  if (existing.status === "voided") {
    throw new AppError("VALIDATION_ERROR", "Voided expenses cannot be edited.", 400);
  }
  if (auth.role !== "admin" && existing.created_by !== auth.user.id) {
    throw new AppError(
      "FORBIDDEN",
      "Only Trip Administrators or the expense creator can edit this expense.",
      403
    );
  }

  const rpcSplits = await prepareValidatedExpenseSplits({
    tripId: parsed.data.tripId,
    callerRole: auth.role,
    amountMinor: parsed.data.amountMinor,
    currency: parsed.data.currency,
    paidBy: parsed.data.paidBy,
    expenseDate: parsed.data.expenseDate,
    splitType: parsed.data.splitType,
    participantIds: parsed.data.participantIds,
    exactAllocations: parsed.data.exactAllocations,
    overrideUserIds: parsed.data.overrideUserIds,
    overrideReason: parsed.data.overrideReason,
  });

  const { data, error } = await supabase.rpc("update_expense_with_splits", {
    p_trip_id: parsed.data.tripId,
    p_expense_id: parsed.data.expenseId,
    p_expected_version: parsed.data.expectedVersion,
    p_title: parsed.data.title,
    p_description: parsed.data.description,
    p_category: parsed.data.category,
    p_amount_minor: parsed.data.amountMinor,
    p_paid_by: parsed.data.paidBy,
    p_expense_date: parsed.data.expenseDate,
    p_split_type: parsed.data.splitType,
    p_is_fixed_cost: parsed.data.isFixedCost,
    p_notes: parsed.data.notes,
    p_override_reason: parsed.data.overrideReason,
    p_splits: rpcSplits,
  });

  if (error || typeof data !== "number") {
    throw mapDatabaseError(error, "Unable to update expense.");
  }

  return { newVersion: data };
}

export async function voidExpenseService(input: {
  tripId: string;
  expenseId: string;
  expectedVersion?: number | null;
}): Promise<{ newVersion: number }> {
  const parsed = voidExpenseSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Invalid expense void request.", 400);
  }

  const auth = await requireTripMembership(parsed.data.tripId, { requireActive: true });
  const supabase = await createSupabaseServerClient();

  const { data: existing, error: existingErr } = await supabase
    .from("expenses")
    .select("created_by")
    .eq("id", parsed.data.expenseId)
    .eq("trip_id", parsed.data.tripId)
    .maybeSingle();

  if (existingErr) throw mapDatabaseError(existingErr, "Unable to load expense.");
  if (!existing) throw new AppError("NOT_FOUND", "Expense not found.", 404);
  if (auth.role !== "admin" && existing.created_by !== auth.user.id) {
    throw new AppError(
      "FORBIDDEN",
      "Only Trip Administrators or the expense creator can void this expense.",
      403
    );
  }

  const { data, error } = await supabase.rpc("void_expense", {
    p_trip_id: parsed.data.tripId,
    p_expense_id: parsed.data.expenseId,
    p_expected_version: parsed.data.expectedVersion,
  });

  if (error || typeof data !== "number") {
    throw mapDatabaseError(error, "Unable to void expense.");
  }

  return { newVersion: data };
}
