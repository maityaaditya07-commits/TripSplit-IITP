import {
  calculateTripBalances,
  ReconciliationError,
  type MemberAssignedShareItem,
  type MemberBalanceRecord,
  type ReconciliationDiagnostics,
  type ReconciliationErrorCode,
  type TripBalanceSummary,
} from "@/engines/balance.engine";
import {
  DebtSimplificationError,
  simplifyDebts,
  type DebtSimplificationResult,
  type SuggestedRepaymentTransfer,
} from "@/engines/debt-simplification.engine";
import { requireTripMembership } from "@/lib/auth/authorization";
import { AppError, mapDatabaseError } from "@/lib/errors/db-error";
import { chunkIds, fetchAllByKeyset, fetchAllPaginated } from "@/lib/supabase/pagination";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { MemberRole, TripStatus } from "@/types";

export interface EnrichedMemberAssignedShare extends MemberAssignedShareItem {
  paidByName: string;
}

export interface EnrichedMemberBalance extends Omit<MemberBalanceRecord, "assignedShares"> {
  fullName: string;
  avatarUrl: string | null;
  role: MemberRole;
  isCurrentUser: boolean;
  assignedShares: EnrichedMemberAssignedShare[];
}

export interface EnrichedSuggestedTransfer extends SuggestedRepaymentTransfer {
  fromUserName: string;
  fromAvatarUrl: string | null;
  toUserName: string;
  toAvatarUrl: string | null;
  fromDebtMinor: number;
  toCreditMinor: number;
  explanation: string;
}

export interface TripBalancesWorkspaceSuccess {
  ok: true;
  tripId: string;
  tripName: string;
  baseCurrency: string;
  tripStatus: TripStatus;
  startDate: string;
  endDate: string;
  currentUserId: string;
  summary: Omit<TripBalanceSummary, "memberBalances"> & {
    memberBalances: EnrichedMemberBalance[];
  };
  simplification: Omit<DebtSimplificationResult, "transfers"> & {
    transfers: EnrichedSuggestedTransfer[];
  };
}

export interface TripBalancesWorkspaceFailure {
  ok: false;
  tripId: string;
  tripName: string;
  baseCurrency: string;
  tripStatus: TripStatus;
  startDate: string;
  endDate: string;
  currentUserId: string;
  reconciliationError: {
    code: ReconciliationErrorCode | DebtSimplificationError["code"];
    message: string;
    diagnostics: ReconciliationDiagnostics | null;
  };
}

export type TripBalancesWorkspaceData = TripBalancesWorkspaceSuccess | TripBalancesWorkspaceFailure;

function buildTransferExplanation(params: {
  fromName: string;
  toName: string;
  transferMinor: number;
  fromDebtMinor: number;
  toCreditMinor: number;
}): string {
  const { fromName, toName, transferMinor, fromDebtMinor, toCreditMinor } = params;
  if (transferMinor === fromDebtMinor && transferMinor === toCreditMinor) {
    return `Settles ${fromName}'s full net debt and ${toName}'s full receivable.`;
  }
  if (transferMinor === fromDebtMinor) {
    return `Clears ${fromName}'s full net debt toward ${toName}'s net receivable.`;
  }
  if (transferMinor === toCreditMinor) {
    return `Settles ${toName}'s remaining net receivable from ${fromName}'s balance.`;
  }
  return `Partially settles ${fromName}'s net debt toward ${toName}'s net receivable.`;
}

/**
 * Trusted server-side Trip Balances & Debt Simplification loader.
 *
 * - Authenticates caller & enforces trip membership (`active` or historical `left`).
 * - Batches trip-scoped queries with zero N+1 round-trips and zero cross-trip joins.
 * - Never writes or fabricates settlement records when computing suggestions.
 * - Exposes explicit reconciliation failures rather than masking corrupted data.
 */
export async function getTripBalancesWorkspaceService(
  tripId: string
): Promise<TripBalancesWorkspaceData> {
  const auth = await requireTripMembership(tripId);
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
      .select("id, name, base_currency, status, start_date, end_date")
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
            "id, trip_id, title, category, amount_minor, currency, paid_by, expense_date, split_type, status"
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
          .select("id, trip_id, from_user_id, to_user_id, amount_minor, currency, status")
          .eq("trip_id", tripId)
          .order("id", { ascending: true })
          .limit(limit);
        if (afterId) q = q.gt("id", afterId);
        return q;
      },
      { errorMessage: "Unable to inspect settlement records." }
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
    ])
  );

  const profileMap = new Map<string, { fullName: string; avatarUrl: string | null }>();
  for (const idChunk of chunkIds(userIds)) {
    const { data: profiles, error: profErr } = await supabase
      .from("profiles")
      .select("id, full_name, avatar_url")
      .in("id", idChunk);

    if (profErr) throw mapDatabaseError(profErr, "Unable to load member profiles.");
    for (const p of profiles ?? []) {
      profileMap.set(p.id, {
        fullName: p.full_name || "Trip Member",
        avatarUrl: p.avatar_url ?? null,
      });
    }
  }

  const periodCountByUser = new Map<string, number>();
  for (const p of periodRows ?? []) {
    periodCountByUser.set(p.user_id, (periodCountByUser.get(p.user_id) ?? 0) + 1);
  }

  const roleByUser = new Map<string, MemberRole>();
  for (const m of memberRows ?? []) {
    roleByUser.set(m.user_id, m.role);
  }

  try {
    const balanceSummary = calculateTripBalances({
      tripId: tripRow.id,
      baseCurrency: tripRow.base_currency,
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
        splitType: e.split_type,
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
        status: st.status,
      })),
    });

    const simplification = simplifyDebts(
      balanceSummary.memberBalances.map((m) => ({
        userId: m.userId,
        netMinor: m.netMinor,
      })),
      balanceSummary.currency
    );

    const netByUser = new Map<string, number>();
    for (const m of balanceSummary.memberBalances) {
      netByUser.set(m.userId, m.netMinor);
    }

    const enrichedMembers: EnrichedMemberBalance[] = balanceSummary.memberBalances.map((m) => {
      const prof = profileMap.get(m.userId);
      return {
        ...m,
        fullName: prof?.fullName ?? "Trip Member",
        avatarUrl: prof?.avatarUrl ?? null,
        role: roleByUser.get(m.userId) ?? "member",
        isCurrentUser: m.userId === auth.user.id,
        assignedShares: m.assignedShares.map((sh) => ({
          ...sh,
          paidByName: profileMap.get(sh.paidBy)?.fullName ?? "Trip Member",
        })),
      };
    });

    const enrichedTransfers: EnrichedSuggestedTransfer[] = simplification.transfers.map((t) => {
      const fromProf = profileMap.get(t.fromUserId);
      const toProf = profileMap.get(t.toUserId);
      const fromName = fromProf?.fullName ?? "Trip Member";
      const toName = toProf?.fullName ?? "Trip Member";
      const fromDebtMinor = Math.max(0, -(netByUser.get(t.fromUserId) ?? 0));
      const toCreditMinor = Math.max(0, netByUser.get(t.toUserId) ?? 0);

      return {
        ...t,
        fromUserName: fromName,
        fromAvatarUrl: fromProf?.avatarUrl ?? null,
        toUserName: toName,
        toAvatarUrl: toProf?.avatarUrl ?? null,
        fromDebtMinor,
        toCreditMinor,
        explanation: buildTransferExplanation({
          fromName,
          toName,
          transferMinor: t.amountMinor,
          fromDebtMinor,
          toCreditMinor,
        }),
      };
    });

    return {
      ok: true,
      tripId: tripRow.id,
      tripName: tripRow.name,
      baseCurrency: balanceSummary.currency,
      tripStatus: tripRow.status,
      startDate: tripRow.start_date,
      endDate: tripRow.end_date,
      currentUserId: auth.user.id,
      summary: {
        ...balanceSummary,
        memberBalances: enrichedMembers,
      },
      simplification: {
        ...simplification,
        transfers: enrichedTransfers,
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
        startDate: tripRow.start_date,
        endDate: tripRow.end_date,
        currentUserId: auth.user.id,
        reconciliationError: {
          code: err.code,
          message: err.message,
          diagnostics: err.diagnostics,
        },
      };
    }
    if (err instanceof DebtSimplificationError) {
      return {
        ok: false,
        tripId: tripRow.id,
        tripName: tripRow.name,
        baseCurrency: tripRow.base_currency,
        tripStatus: tripRow.status,
        startDate: tripRow.start_date,
        endDate: tripRow.end_date,
        currentUserId: auth.user.id,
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
