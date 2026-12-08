import { ZodError } from "zod";
import {
  AnalyticsError,
  calculateTripAnalytics,
  formatDateKeyInTimeZone,
  type CurrencyAnalyticsReport,
  type TripAnalyticsReport,
} from "@/engines/analytics.engine";
import { ReconciliationError, type ReconciliationDiagnostics } from "@/engines/balance.engine";
import {
  buildSafeCsvFilename,
  buildTripFinancialCsvReport,
  type CsvExportExpenseRow,
  type CsvExportSettlementRow,
} from "@/engines/csv-export.engine";
import { DebtSimplificationError } from "@/engines/debt-simplification.engine";
import { minorToEditableMajorString } from "@/engines/money";
import { requireTripMembership } from "@/lib/auth/authorization";
import { AppError, mapDatabaseError } from "@/lib/errors/db-error";
import { chunkIds, fetchAllByKeyset, fetchAllPaginated } from "@/lib/supabase/pagination";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  analyticsFilterSchema,
  analyticsTripIdSchema,
  type AnalyticsFilterInput,
} from "@/lib/validations/analytics";
import type { MemberRole, SettlementStatus, SplitType, TripStatus } from "@/types";

export interface AnalyticsMemberMeta {
  userId: string;
  fullName: string;
  role: MemberRole;
  status: "active" | "left";
}

export interface TripAnalyticsWorkspaceSuccess {
  ok: true;
  tripId: string;
  tripName: string;
  originName: string;
  destinationName: string;
  tripStartDate: string;
  tripEndDate: string;
  baseCurrency: string;
  tripStatus: TripStatus;
  timeZone: string;
  budgetFeatureSupported: false;
  appliedFilters: AnalyticsFilterInput;
  members: AnalyticsMemberMeta[];
  report: TripAnalyticsReport;
  exportRows: {
    expenses: CsvExportExpenseRow[];
    settlements: CsvExportSettlementRow[];
  };
}

export interface TripAnalyticsWorkspaceFailure {
  ok: false;
  tripId: string;
  tripName: string;
  baseCurrency: string;
  tripStatus: TripStatus;
  timeZone: string;
  appliedFilters: AnalyticsFilterInput;
  reconciliationError: {
    code: string;
    message: string;
    diagnostics: ReconciliationDiagnostics | null;
  };
}

export type TripAnalyticsWorkspaceData =
  TripAnalyticsWorkspaceSuccess | TripAnalyticsWorkspaceFailure;

/**
 * Authoritative server-side loader for `/trips/[tripId]/analytics` and CSV report exports.
 *
 * - Authenticates caller and verifies trip membership (`active` or departed historical `left`).
 * - Executes zero N+1 / zero cross-trip / zero duplicate-join queries.
 * - Uses canonical UTC (`timeZone = "UTC"`) bucketing consistent with TripSplit date storage.
 * - Exposes explicit reconciliation errors instead of masking corrupted data.
 */
export async function getTripAnalyticsWorkspaceService(
  rawTripId: string,
  rawFilters: unknown = {}
): Promise<TripAnalyticsWorkspaceData> {
  let tripId: string;
  let filters: AnalyticsFilterInput;
  try {
    tripId = analyticsTripIdSchema.parse(rawTripId);
    filters = analyticsFilterSchema.parse(rawFilters);
  } catch (err) {
    if (err instanceof ZodError) {
      throw new AppError(
        "VALIDATION_ERROR",
        err.issues[0]?.message ?? "Invalid analytics parameters.",
        400
      );
    }
    throw err;
  }

  await requireTripMembership(tripId);
  const supabase = await createSupabaseServerClient();

  const [
    { data: tripRow, error: tripErr },
    { data: memberRows, error: memErr },
    periodRows,
    expenseRows,
    splitRows,
    settlementRows,
  ] = await Promise.all([
    supabase
      .from("trips")
      .select(
        "id, name, origin_name, destination_name, base_currency, status, start_date, end_date"
      )
      .eq("id", tripId)
      .maybeSingle(),
    supabase
      .from("trip_members")
      .select("user_id, role, status")
      .eq("trip_id", tripId)
      .order("joined_at", { ascending: true }),
    fetchAllPaginated(
      (from, to) =>
        supabase
          .from("membership_periods")
          .select("id, user_id, joined_at")
          .eq("trip_id", tripId)
          .order("id", { ascending: true })
          .range(from, to),
      {
        errorMessage: "Unable to load membership history.",
        dedupeKey: (r) => r.id ?? `${r.user_id}:${r.joined_at}`,
      }
    ),
    fetchAllByKeyset(
      (afterId, limit) => {
        let q = supabase
          .from("expenses")
          .select(
            "id, trip_id, title, description, category, amount_minor, currency, paid_by, expense_date, split_type, notes, status"
          )
          .eq("trip_id", tripId)
          .order("id", { ascending: true })
          .limit(limit);
        if (afterId) q = q.gt("id", afterId);
        return q;
      },
      { errorMessage: "Unable to load trip expenses." }
    ),
    fetchAllByKeyset(
      (afterId, limit) => {
        let q = supabase
          .from("expense_splits")
          .select("id, expense_id, trip_id, user_id, share_minor, is_admin_override")
          .eq("trip_id", tripId)
          .order("id", { ascending: true })
          .limit(limit);
        if (afterId) q = q.gt("id", afterId);
        return q;
      },
      { errorMessage: "Unable to load expense splits." }
    ),
    fetchAllByKeyset(
      (afterId, limit) => {
        let q = supabase
          .from("settlements")
          .select(
            "id, trip_id, from_user_id, to_user_id, amount_minor, currency, status, confirmed_at, disputed_at, cancelled_at, dispute_reason, notes, created_at"
          )
          .eq("trip_id", tripId)
          .order("id", { ascending: true })
          .limit(limit);
        if (afterId) q = q.gt("id", afterId);
        return q;
      },
      { errorMessage: "Unable to load settlements." }
    ),
  ]);

  if (tripErr) throw mapDatabaseError(tripErr, "Unable to load trip details.");
  if (!tripRow) throw new AppError("NOT_FOUND", "Trip not found.", 404);
  if (memErr) throw mapDatabaseError(memErr, "Unable to load trip members.");

  const userIds = Array.from(
    new Set([
      ...(memberRows ?? []).map((m) => m.user_id),
      ...expenseRows.map((e) => e.paid_by),
      ...splitRows.map((s) => s.user_id),
      ...settlementRows.flatMap((s) => [s.from_user_id, s.to_user_id]),
    ])
  );

  // Exclude unnecessary PII (phone, avatar_url) from financial analytics/export fetches
  const profileNameMap = new Map<string, string>();
  for (const idChunk of chunkIds(userIds)) {
    const { data: profiles, error: profErr } = await supabase
      .from("profiles")
      .select("id, full_name")
      .in("id", idChunk);

    if (profErr) throw mapDatabaseError(profErr, "Unable to load member names.");
    for (const p of profiles ?? []) {
      profileNameMap.set(p.id, p.full_name || "Trip Member");
    }
  }

  const periodCountByUser = new Map<string, number>();
  for (const p of periodRows ?? []) {
    periodCountByUser.set(p.user_id, (periodCountByUser.get(p.user_id) ?? 0) + 1);
  }

  const timeZone = "UTC";
  const members: AnalyticsMemberMeta[] = (memberRows ?? []).map((m) => ({
    userId: m.user_id,
    fullName: profileNameMap.get(m.user_id) ?? "Trip Member",
    role: m.role,
    status: m.status,
  }));

  try {
    const report = calculateTripAnalytics({
      tripId: tripRow.id,
      baseCurrency: tripRow.base_currency,
      tripStartDate: tripRow.start_date,
      tripEndDate: tripRow.end_date,
      timeZone,
      fromDate: filters.fromDate,
      toDate: filters.toDate,
      members: (memberRows ?? []).map((m) => ({
        userId: m.user_id,
        status: m.status,
        periodCount: Math.max(1, periodCountByUser.get(m.user_id) ?? 1),
      })),
      expenses: (expenseRows ?? []).map((e) => ({
        id: e.id,
        tripId: e.trip_id,
        title: e.title,
        category: e.category,
        amountMinor: Number(e.amount_minor),
        currency: e.currency,
        paidBy: e.paid_by,
        expenseDate: e.expense_date,
        splitType: e.split_type as SplitType,
        status: e.status,
      })),
      splits: (splitRows ?? []).map((s) => ({
        id: s.id,
        expenseId: s.expense_id,
        tripId: s.trip_id,
        userId: s.user_id,
        shareMinor: Number(s.share_minor),
        isAdminOverride: s.is_admin_override,
      })),
      settlements: (settlementRows ?? []).map((st) => ({
        id: st.id,
        tripId: st.trip_id,
        fromUserId: st.from_user_id,
        toUserId: st.to_user_id,
        amountMinor: Number(st.amount_minor),
        currency: st.currency,
        status: st.status as SettlementStatus,
      })),
    });

    // Build pre-grouped itemized rows for safe CSV export without extra DB round-trips
    const splitSummaryMap = new Map<string, string[]>();
    const currencyByExpenseId = new Map<string, string>();
    for (const e of expenseRows ?? []) {
      currencyByExpenseId.set(e.id, e.currency);
    }
    for (const sp of splitRows ?? []) {
      const expCurrency = currencyByExpenseId.get(sp.expense_id) ?? tripRow.base_currency;
      const memberName = profileNameMap.get(sp.user_id) ?? "Trip Member";
      const shareStr = minorToEditableMajorString(Number(sp.share_minor), expCurrency);
      const overrideTag = sp.is_admin_override ? " [override]" : "";
      const list = splitSummaryMap.get(sp.expense_id) ?? [];
      list.push(`${memberName}: ${shareStr}${overrideTag}`);
      splitSummaryMap.set(sp.expense_id, list);
    }

    const exportExpenses: CsvExportExpenseRow[] = [];
    for (const e of expenseRows ?? []) {
      if (e.status === "voided" && !filters.includeVoided) continue;
      const dateKey = formatDateKeyInTimeZone(e.expense_date, timeZone);
      if (filters.fromDate && dateKey < filters.fromDate) continue;
      if (filters.toDate && dateKey > filters.toDate) continue;

      exportExpenses.push({
        id: e.id,
        expenseDate: e.expense_date,
        reportingDateKey: dateKey,
        title: e.title,
        description: e.description,
        category: e.category,
        currency: e.currency,
        amountMinor: Number(e.amount_minor),
        paidByName: profileNameMap.get(e.paid_by) ?? "Trip Member",
        splitType: e.split_type,
        status: e.status,
        splitSummary: (splitSummaryMap.get(e.id) ?? []).sort().join(" | "),
        notes: e.notes ?? "",
      });
    }

    exportExpenses.sort(
      (a, b) => b.expenseDate.localeCompare(a.expenseDate) || a.id.localeCompare(b.id)
    );

    const exportSettlements: CsvExportSettlementRow[] = (settlementRows ?? [])
      .map((st) => ({
        id: st.id,
        status: st.status,
        fromUserName: profileNameMap.get(st.from_user_id) ?? "Trip Member",
        toUserName: profileNameMap.get(st.to_user_id) ?? "Trip Member",
        currency: st.currency,
        amountMinor: Number(st.amount_minor),
        createdAt: st.created_at,
        confirmedAt: st.confirmed_at,
        disputedAt: st.disputed_at,
        cancelledAt: st.cancelled_at,
        disputeReason: st.dispute_reason,
        notes: st.notes ?? "",
      }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));

    return {
      ok: true,
      tripId: tripRow.id,
      tripName: tripRow.name,
      originName: tripRow.origin_name,
      destinationName: tripRow.destination_name,
      tripStartDate: tripRow.start_date,
      tripEndDate: tripRow.end_date,
      baseCurrency: tripRow.base_currency,
      tripStatus: tripRow.status,
      timeZone,
      budgetFeatureSupported: false,
      appliedFilters: filters,
      members,
      report,
      exportRows: {
        expenses: exportExpenses,
        settlements: exportSettlements,
      },
    };
  } catch (err) {
    if (err instanceof ReconciliationError) {
      return {
        ok: false,
        tripId: tripRow.id,
        tripName: tripRow.name,
        baseCurrency: tripRow.base_currency,
        tripStatus: tripRow.status,
        timeZone,
        appliedFilters: filters,
        reconciliationError: {
          code: err.code,
          message: err.message,
          diagnostics: err.diagnostics,
        },
      };
    }
    if (err instanceof AnalyticsError || err instanceof DebtSimplificationError) {
      return {
        ok: false,
        tripId: tripRow.id,
        tripName: tripRow.name,
        baseCurrency: tripRow.base_currency,
        tripStatus: tripRow.status,
        timeZone,
        appliedFilters: filters,
        reconciliationError: {
          code: err.code,
          message: err.message,
          diagnostics: null,
        },
      };
    }
    throw err;
  }
}

export async function exportTripAnalyticsCsvService(
  rawTripId: string,
  rawFilters: unknown = {}
): Promise<{ filename: string; csvContent: string }> {
  const workspace = await getTripAnalyticsWorkspaceService(rawTripId, rawFilters);

  if (!workspace.ok) {
    throw new AppError(
      "CONFLICT",
      `Cannot export report while financial reconciliation failed: ${workspace.reconciliationError.message}`,
      409
    );
  }

  const memberNamesById = new Map<string, string>(
    workspace.members.map((m) => [m.userId, m.fullName])
  );
  const nowIso = new Date().toISOString();
  const dateStamp = nowIso.slice(0, 10);

  const reportsByCurrency: Record<string, CurrencyAnalyticsReport> =
    workspace.report.reportsByCurrency;

  const csvContent = buildTripFinancialCsvReport({
    tripId: workspace.tripId,
    tripName: workspace.tripName,
    originName: workspace.originName,
    destinationName: workspace.destinationName,
    tripStartDate: workspace.tripStartDate,
    tripEndDate: workspace.tripEndDate,
    timeZone: workspace.timeZone,
    exportedAtIso: nowIso,
    memberNamesById,
    reportsByCurrency,
    expenses: workspace.exportRows.expenses,
    settlements: workspace.exportRows.settlements,
  });

  return {
    filename: buildSafeCsvFilename(workspace.tripName, dateStamp),
    csvContent,
  };
}
