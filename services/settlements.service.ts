import { ZodError } from "zod";
import {
  assertSettlementTransitionPolicy,
  SettlementLifecycleError,
  validateSettlementCreationPolicy,
} from "@/engines/settlement.engine";
import { requireTripMembership } from "@/lib/auth/authorization";
import { AppError, mapDatabaseError } from "@/lib/errors/db-error";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  cancelSettlementSchema,
  confirmSettlementSchema,
  disputeSettlementSchema,
  recordSettlementSchema,
  settlementFilterSchema,
  type CancelSettlementInput,
  type ConfirmSettlementInput,
  type DisputeSettlementInput,
  type RecordSettlementInput,
  type SettlementFilterInput,
} from "@/lib/validations/settlements";
import { formatActivitySummary, type ActivityLogEntry } from "@/services/activity.service";
import {
  getTripBalancesWorkspaceService,
  type TripBalancesWorkspaceData,
} from "@/services/balances.service";
import type { MemberRole, SettlementStatus, TripStatus } from "@/types";

export interface SettlementAuditEvent {
  id: string;
  action: string;
  title: string;
  detail: string;
  actorId: string | null;
  actorName: string;
  createdAt: string;
  metadata: Record<string, unknown>;
}

export interface SettlementRecordItem {
  id: string;
  tripId: string;
  fromUserId: string;
  fromUserName: string;
  toUserId: string;
  toUserName: string;
  amountMinor: number;
  currency: string;
  status: SettlementStatus;
  recordedBy: string;
  recordedByName: string;
  confirmedBy: string | null;
  confirmedByName: string | null;
  confirmedAt: string | null;
  disputedBy: string | null;
  disputedByName: string | null;
  disputedAt: string | null;
  disputeReason: string | null;
  cancelledBy: string | null;
  cancelledByName: string | null;
  cancelledAt: string | null;
  settledAt: string | null;
  notes: string;
  version: number;
  createdAt: string;
  updatedAt: string;
  canConfirm: boolean;
  canDispute: boolean;
  canCancel: boolean;
  auditEvents: SettlementAuditEvent[];
}

export interface SettlementMemberOption {
  userId: string;
  fullName: string;
  role: MemberRole;
  status: "active" | "left";
}

export interface TripSettlementsWorkspaceData {
  tripId: string;
  tripName: string;
  baseCurrency: string;
  tripStatus: TripStatus;
  currentUserId: string;
  currentUserRole: MemberRole;
  canRecordSettlement: boolean;
  balances: TripBalancesWorkspaceData;
  members: SettlementMemberOption[];
  pendingSettlements: SettlementRecordItem[];
  historySettlements: SettlementRecordItem[];
  allHistoryCount: number;
  appliedFilters: SettlementFilterInput;
}

function mapSettlementEngineError(err: unknown): never {
  if (err instanceof ZodError) {
    const first = err.issues[0];
    throw new AppError("VALIDATION_ERROR", first?.message || "Invalid settlement input.", 400);
  }
  if (err instanceof SettlementLifecycleError) {
    const status =
      err.code === "UNAUTHORIZED_ACTOR" ||
      err.code === "ARCHIVED_TRIP" ||
      err.code === "CROSS_TRIP_SETTLEMENT"
        ? 403
        : err.code === "VERSION_CONFLICT" || err.code === "INVALID_STATUS_TRANSITION"
          ? 409
          : 400;
    const code =
      status === 403 ? "FORBIDDEN" : status === 409 ? "CONFLICT" : ("VALIDATION_ERROR" as const);
    throw new AppError(code, err.message, status);
  }
  throw err;
}

export async function getTripSettlementsWorkspaceService(
  tripId: string,
  rawFilters: Partial<SettlementFilterInput> = {}
): Promise<TripSettlementsWorkspaceData> {
  const auth = await requireTripMembership(tripId);
  const filters = settlementFilterSchema.parse(rawFilters);
  const supabase = await createSupabaseServerClient();

  const [
    balances,
    { data: tripRow, error: tripErr },
    { data: memberRows, error: memErr },
    { data: settlementRows, error: setErr },
    { data: activityRows, error: logErr },
  ] = await Promise.all([
    getTripBalancesWorkspaceService(tripId),
    supabase.from("trips").select("id, name, base_currency, status").eq("id", tripId).maybeSingle(),
    supabase
      .from("trip_members")
      .select("user_id, role, status")
      .eq("trip_id", tripId)
      .order("joined_at", { ascending: true }),
    supabase
      .from("settlements")
      .select(
        "id, trip_id, from_user_id, to_user_id, amount_minor, currency, status, recorded_by, confirmed_by, confirmed_at, disputed_by, disputed_at, dispute_reason, cancelled_by, cancelled_at, settled_at, notes, version, created_at, updated_at"
      )
      .eq("trip_id", tripId)
      .order("created_at", { ascending: false }),
    supabase
      .from("activity_logs")
      .select("id, trip_id, actor_id, action, entity_type, entity_id, metadata, created_at")
      .eq("trip_id", tripId)
      .eq("entity_type", "settlement")
      .order("created_at", { ascending: true }),
  ]);

  if (tripErr) throw mapDatabaseError(tripErr, "Unable to load trip details.");
  if (!tripRow) throw new AppError("NOT_FOUND", "Trip not found.", 404);
  if (memErr) throw mapDatabaseError(memErr, "Unable to load trip members.");
  if (setErr) throw mapDatabaseError(setErr, "Unable to load settlements.");
  if (logErr) throw mapDatabaseError(logErr, "Unable to load settlement audit trail.");

  const userIds = Array.from(
    new Set([
      ...(memberRows ?? []).map((m) => m.user_id),
      ...(settlementRows ?? []).flatMap((s) =>
        [
          s.from_user_id,
          s.to_user_id,
          s.recorded_by,
          s.confirmed_by,
          s.disputed_by,
          s.cancelled_by,
        ].filter((id): id is string => Boolean(id))
      ),
      ...(activityRows ?? []).map((a) => a.actor_id).filter((id): id is string => Boolean(id)),
    ])
  );

  const profileMap = new Map<string, string>();
  if (userIds.length > 0) {
    const { data: profiles, error: profErr } = await supabase
      .from("profiles")
      .select("id, full_name")
      .in("id", userIds);

    if (profErr) throw mapDatabaseError(profErr, "Unable to load member profiles.");
    for (const p of profiles ?? []) {
      profileMap.set(p.id, p.full_name || "Trip Member");
    }
  }

  const eventsBySettlement = new Map<string, SettlementAuditEvent[]>();
  for (const log of activityRows ?? []) {
    if (!log.entity_id) continue;
    const actorName = log.actor_id ? (profileMap.get(log.actor_id) ?? "Trip Member") : "System";
    const entry: ActivityLogEntry = {
      id: log.id,
      tripId: log.trip_id,
      actorId: log.actor_id,
      actorName,
      action: log.action,
      entityType: log.entity_type,
      entityId: log.entity_id,
      metadata:
        log.metadata && typeof log.metadata === "object" && !Array.isArray(log.metadata)
          ? (log.metadata as Record<string, unknown>)
          : {},
      createdAt: log.created_at,
    };
    const formatted = formatActivitySummary(entry);
    const list = eventsBySettlement.get(log.entity_id) ?? [];
    list.push({
      id: log.id,
      action: log.action,
      title: formatted.title,
      detail: formatted.detail,
      actorId: log.actor_id,
      actorName,
      createdAt: log.created_at,
      metadata: entry.metadata,
    });
    eventsBySettlement.set(log.entity_id, list);
  }

  const isTripEditable = tripRow.status !== "archived";

  const enrichedAll: SettlementRecordItem[] = (settlementRows ?? []).map((row) => {
    const isPending = row.status === "recorded";
    const isReceiver = row.to_user_id === auth.user.id;
    const isPayerOrCreator = row.from_user_id === auth.user.id || row.recorded_by === auth.user.id;

    return {
      id: row.id,
      tripId: row.trip_id,
      fromUserId: row.from_user_id,
      fromUserName: profileMap.get(row.from_user_id) ?? "Trip Member",
      toUserId: row.to_user_id,
      toUserName: profileMap.get(row.to_user_id) ?? "Trip Member",
      amountMinor: Number(row.amount_minor),
      currency: row.currency,
      status: row.status,
      recordedBy: row.recorded_by,
      recordedByName: profileMap.get(row.recorded_by) ?? "Trip Member",
      confirmedBy: row.confirmed_by,
      confirmedByName: row.confirmed_by
        ? (profileMap.get(row.confirmed_by) ?? "Trip Member")
        : null,
      confirmedAt: row.confirmed_at,
      disputedBy: row.disputed_by,
      disputedByName: row.disputed_by ? (profileMap.get(row.disputed_by) ?? "Trip Member") : null,
      disputedAt: row.disputed_at,
      disputeReason: row.dispute_reason,
      cancelledBy: row.cancelled_by,
      cancelledByName: row.cancelled_by
        ? (profileMap.get(row.cancelled_by) ?? "Trip Member")
        : null,
      cancelledAt: row.cancelled_at,
      settledAt: row.settled_at,
      notes: row.notes,
      version: row.version,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      canConfirm: isTripEditable && isPending && isReceiver,
      canDispute: isTripEditable && isPending && isReceiver,
      canCancel: isTripEditable && isPending && isPayerOrCreator,
      auditEvents: eventsBySettlement.get(row.id) ?? [],
    };
  });

  const pendingSettlements = enrichedAll.filter((s) => s.status === "recorded");
  const allHistory = enrichedAll.filter((s) => s.status !== "recorded");

  const historySettlements = allHistory.filter((item) => {
    if (filters.status && item.status !== filters.status) return false;
    if (filters.fromUserId && item.fromUserId !== filters.fromUserId) return false;
    if (filters.toUserId && item.toUserId !== filters.toUserId) return false;
    const itemDay = (item.settledAt ?? item.createdAt).slice(0, 10);
    if (filters.fromDate && itemDay < filters.fromDate) return false;
    if (filters.toDate && itemDay > filters.toDate) return false;
    return true;
  });

  const members: SettlementMemberOption[] = (memberRows ?? []).map((m) => ({
    userId: m.user_id,
    fullName: profileMap.get(m.user_id) ?? "Trip Member",
    role: m.role,
    status: m.status,
  }));

  return {
    tripId: tripRow.id,
    tripName: tripRow.name,
    baseCurrency: tripRow.base_currency,
    tripStatus: tripRow.status,
    currentUserId: auth.user.id,
    currentUserRole: auth.role,
    canRecordSettlement: isTripEditable && members.length > 1,
    balances,
    members,
    pendingSettlements,
    historySettlements,
    allHistoryCount: allHistory.length,
    appliedFilters: filters,
  };
}

export async function recordSettlementService(
  rawInput: unknown
): Promise<{ settlementId: string }> {
  let input: RecordSettlementInput;
  try {
    input = recordSettlementSchema.parse(rawInput);
  } catch (err) {
    mapSettlementEngineError(err);
  }

  const auth = await requireTripMembership(input.tripId);
  const supabase = await createSupabaseServerClient();

  const [{ data: tripRow, error: tripErr }, { data: memberRows, error: memErr }] =
    await Promise.all([
      supabase.from("trips").select("base_currency, status").eq("id", input.tripId).maybeSingle(),
      supabase.from("trip_members").select("user_id").eq("trip_id", input.tripId),
    ]);

  if (tripErr) throw mapDatabaseError(tripErr, "Unable to verify trip.");
  if (!tripRow) throw new AppError("NOT_FOUND", "Trip not found.", 404);
  if (memErr) throw mapDatabaseError(memErr, "Unable to verify trip members.");

  const memberIds = new Set((memberRows ?? []).map((m) => m.user_id));

  try {
    validateSettlementCreationPolicy({
      tripId: input.tripId,
      tripStatus: tripRow.status,
      tripCurrency: tripRow.base_currency,
      memberIds,
      fromUserId: auth.user.id,
      toUserId: input.toUserId,
      amountMinor: input.amountMinor,
      currency: input.currency,
    });
  } catch (err) {
    mapSettlementEngineError(err);
  }

  const { data: settlementId, error } = await supabase.rpc("record_settlement", {
    p_trip_id: input.tripId,
    p_to_user_id: input.toUserId,
    p_amount_minor: input.amountMinor,
    p_currency: tripRow.base_currency,
    p_notes: input.notes,
    p_settled_at: input.settledAt,
    p_idempotency_key: input.idempotencyKey,
  });

  if (error || !settlementId) {
    throw mapDatabaseError(error, "Unable to record settlement.");
  }

  return { settlementId };
}

async function runSettlementTransition(params: {
  tripId: string;
  settlementId: string;
  expectedVersion: number | null;
  action: "confirm" | "dispute" | "cancel";
  reason?: string;
}): Promise<{ newVersion: number }> {
  const auth = await requireTripMembership(params.tripId);
  const supabase = await createSupabaseServerClient();

  const [{ data: tripRow, error: tripErr }, { data: row, error: rowErr }] = await Promise.all([
    supabase.from("trips").select("status").eq("id", params.tripId).maybeSingle(),
    supabase
      .from("settlements")
      .select("id, trip_id, from_user_id, to_user_id, recorded_by, status, version")
      .eq("id", params.settlementId)
      .eq("trip_id", params.tripId)
      .maybeSingle(),
  ]);

  if (tripErr) throw mapDatabaseError(tripErr, "Unable to verify trip.");
  if (!tripRow) throw new AppError("NOT_FOUND", "Trip not found.", 404);
  if (rowErr) throw mapDatabaseError(rowErr, "Unable to load settlement record.");
  if (!row) throw new AppError("NOT_FOUND", "Settlement not found in this trip.", 404);

  try {
    assertSettlementTransitionPolicy({
      tripId: params.tripId,
      tripStatus: tripRow.status,
      settlementId: row.id,
      settlementTripId: row.trip_id,
      fromUserId: row.from_user_id,
      toUserId: row.to_user_id,
      recordedBy: row.recorded_by,
      currentStatus: row.status,
      currentVersion: row.version,
      expectedVersion: params.expectedVersion,
      actorId: auth.user.id,
      action: params.action,
      disputeReason: params.reason,
    });
  } catch (err) {
    mapSettlementEngineError(err);
  }

  if (params.action === "confirm") {
    const { data, error } = await supabase.rpc("confirm_settlement", {
      p_trip_id: params.tripId,
      p_settlement_id: params.settlementId,
      p_expected_version: params.expectedVersion,
    });
    if (error || typeof data !== "number") {
      throw mapDatabaseError(error, "Unable to confirm settlement receipt.");
    }
    return { newVersion: data };
  }

  if (params.action === "dispute") {
    const { data, error } = await supabase.rpc("dispute_settlement", {
      p_trip_id: params.tripId,
      p_settlement_id: params.settlementId,
      p_reason: params.reason ?? "",
      p_expected_version: params.expectedVersion,
    });
    if (error || typeof data !== "number") {
      throw mapDatabaseError(error, "Unable to dispute settlement.");
    }
    return { newVersion: data };
  }

  const { data, error } = await supabase.rpc("cancel_settlement", {
    p_trip_id: params.tripId,
    p_settlement_id: params.settlementId,
    p_expected_version: params.expectedVersion,
  });
  if (error || typeof data !== "number") {
    throw mapDatabaseError(error, "Unable to cancel settlement.");
  }
  return { newVersion: data };
}

export async function confirmSettlementService(rawInput: unknown): Promise<{ newVersion: number }> {
  let input: ConfirmSettlementInput;
  try {
    input = confirmSettlementSchema.parse(rawInput);
  } catch (err) {
    mapSettlementEngineError(err);
  }
  return runSettlementTransition({
    tripId: input.tripId,
    settlementId: input.settlementId,
    expectedVersion: input.expectedVersion,
    action: "confirm",
  });
}

export async function disputeSettlementService(rawInput: unknown): Promise<{ newVersion: number }> {
  let input: DisputeSettlementInput;
  try {
    input = disputeSettlementSchema.parse(rawInput);
  } catch (err) {
    mapSettlementEngineError(err);
  }
  return runSettlementTransition({
    tripId: input.tripId,
    settlementId: input.settlementId,
    expectedVersion: input.expectedVersion,
    action: "dispute",
    reason: input.reason,
  });
}

export async function cancelSettlementService(rawInput: unknown): Promise<{ newVersion: number }> {
  let input: CancelSettlementInput;
  try {
    input = cancelSettlementSchema.parse(rawInput);
  } catch (err) {
    mapSettlementEngineError(err);
  }
  return runSettlementTransition({
    tripId: input.tripId,
    settlementId: input.settlementId,
    expectedVersion: input.expectedVersion,
    action: "cancel",
  });
}
