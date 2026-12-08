import {
  getAuthenticatedUser,
  requireAuthenticatedUser,
  requireTripAdmin,
  requireTripMembership,
} from "@/lib/auth/authorization";
import { isSupabaseConfigured } from "@/lib/config/env";
import { AppError, mapDatabaseError } from "@/lib/errors/db-error";
import { fetchAllByKeyset } from "@/lib/supabase/pagination";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  createTripSchema,
  isTripCurrencyChangeSafe,
  isValidTripTransition,
  transitionTripStatusSchema,
  updateTripSchema,
  type CreateTripInput,
  type UpdateTripInput,
} from "@/lib/validations/trips";
import type { ActivityLogEntry } from "@/services/activity.service";
import type { CurrencyCode, MemberRole, TripStatus } from "@/types";

export interface TripSummaryCard {
  id: string;
  name: string;
  description: string;
  originName: string;
  destinationName: string;
  startDate: string;
  endDate: string;
  baseCurrency: string;
  status: TripStatus;
  createdBy: string;
  ownerName: string;
  isOwner: boolean;
  myRole: MemberRole;
  myStatus: "active" | "left";
  activeMemberCount: number;
  createdAt: string;
}

export interface PendingInviteCard {
  inviteId: string;
  tripId: string;
  tripName: string;
  originName: string;
  destinationName: string;
  startDate: string;
  endDate: string;
  expiresAt: string;
  invitedByName: string;
}

export interface DashboardSnapshot {
  configured: boolean;
  authenticated: boolean;
  userId: string | null;
  displayName: string;
  stats: {
    totalTrips: number;
    upcomingTrips: number;
    activeTrips: number;
    completedTrips: number;
    archivedTrips: number;
    ownedTrips: number;
    participatingTrips: number;
  };
  trips: TripSummaryCard[];
  pendingInvites: PendingInviteCard[];
  recentActivity: ActivityLogEntry[];
}

export interface TripShellContext {
  id: string;
  name: string;
  description: string;
  originName: string;
  destinationName: string;
  startDate: string;
  endDate: string;
  baseCurrency: string;
  status: TripStatus;
  createdBy: string;
  closedAt: string | null;
  isOwner: boolean;
  currentUserRole: MemberRole;
  currentUserStatus: "active" | "left";
}

export interface TripOverviewData {
  trip: TripShellContext;
  ownerName: string;
  members: Array<{
    userId: string;
    fullName: string;
    avatarUrl: string | null;
    role: MemberRole;
    status: "active" | "left";
    joinedAt: string;
    isOwner: boolean;
  }>;
  upcomingStops: Array<{
    id: string;
    name: string;
    sequenceOrder: number;
    arrivalAt: string | null;
    departureAt: string | null;
  }>;
  expenseSummary: {
    hasExpenses: boolean;
    expenseCount: number;
    totalMinor: number;
    currency: string;
  };
  canChangeCurrency: boolean;
  recentActivity: ActivityLogEntry[];
}

async function fetchProfilesMap(
  userIds: string[]
): Promise<Map<string, { fullName: string; avatarUrl: string | null }>> {
  const uniqueIds = Array.from(new Set(userIds.filter(Boolean)));
  const map = new Map<string, { fullName: string; avatarUrl: string | null }>();
  if (uniqueIds.length === 0) return map;

  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("profiles")
    .select("id, full_name, avatar_url")
    .in("id", uniqueIds);

  for (const row of data ?? []) {
    map.set(row.id, {
      fullName: row.full_name || "TripSplit Traveler",
      avatarUrl: row.avatar_url,
    });
  }
  return map;
}

export async function listUserTripsService(
  statusFilter?: TripStatus
): Promise<{ configured: boolean; authenticated: boolean; trips: TripSummaryCard[] }> {
  if (!isSupabaseConfigured()) {
    return { configured: false, authenticated: false, trips: [] };
  }

  const user = await getAuthenticatedUser();
  if (!user) {
    return { configured: true, authenticated: false, trips: [] };
  }

  const supabase = await createSupabaseServerClient();

  const { data: memberships, error: memErr } = await supabase
    .from("trip_members")
    .select("trip_id, role, status")
    .eq("user_id", user.id);

  if (memErr) {
    throw mapDatabaseError(memErr, "Unable to load trip memberships.");
  }

  const tripIds = (memberships ?? []).map((m) => m.trip_id);
  if (tripIds.length === 0) {
    return { configured: true, authenticated: true, trips: [] };
  }

  let tripsQuery = supabase
    .from("trips")
    .select(
      "id, name, description, origin_name, destination_name, start_date, end_date, base_currency, status, created_by, created_at"
    )
    .in("id", tripIds)
    .order("start_date", { ascending: true });

  if (statusFilter) {
    tripsQuery = tripsQuery.eq("status", statusFilter);
  }

  const [{ data: tripsRows, error: tripsErr }, { data: allActiveMembers, error: countErr }] =
    await Promise.all([
      tripsQuery,
      supabase.from("trip_members").select("trip_id").in("trip_id", tripIds).eq("status", "active"),
    ]);

  if (tripsErr) {
    throw mapDatabaseError(tripsErr, "Unable to load trips.");
  }
  if (countErr) {
    throw mapDatabaseError(countErr, "Unable to load trip member counts.");
  }

  const ownerIds = (tripsRows ?? []).map((t) => t.created_by);
  const profilesMap = await fetchProfilesMap(ownerIds);

  const memberCountByTrip = new Map<string, number>();
  for (const row of allActiveMembers ?? []) {
    memberCountByTrip.set(row.trip_id, (memberCountByTrip.get(row.trip_id) ?? 0) + 1);
  }

  const membershipByTrip = new Map(memberships?.map((m) => [m.trip_id, m]) ?? []);

  const trips: TripSummaryCard[] = (tripsRows ?? []).map((trip) => {
    const myMembership = membershipByTrip.get(trip.id);
    const ownerProfile = profilesMap.get(trip.created_by);
    return {
      id: trip.id,
      name: trip.name,
      description: trip.description,
      originName: trip.origin_name,
      destinationName: trip.destination_name,
      startDate: trip.start_date,
      endDate: trip.end_date,
      baseCurrency: trip.base_currency,
      status: trip.status,
      createdBy: trip.created_by,
      ownerName: ownerProfile?.fullName ?? "Trip Owner",
      isOwner: trip.created_by === user.id,
      myRole: myMembership?.role ?? "member",
      myStatus: myMembership?.status ?? "active",
      activeMemberCount: memberCountByTrip.get(trip.id) ?? 1,
      createdAt: trip.created_at,
    };
  });

  return { configured: true, authenticated: true, trips };
}

export async function getDashboardDataService(): Promise<DashboardSnapshot> {
  const emptyStats = {
    totalTrips: 0,
    upcomingTrips: 0,
    activeTrips: 0,
    completedTrips: 0,
    archivedTrips: 0,
    ownedTrips: 0,
    participatingTrips: 0,
  };

  if (!isSupabaseConfigured()) {
    return {
      configured: false,
      authenticated: false,
      userId: null,
      displayName: "Traveler",
      stats: emptyStats,
      trips: [],
      pendingInvites: [],
      recentActivity: [],
    };
  }

  const user = await getAuthenticatedUser();
  if (!user) {
    return {
      configured: true,
      authenticated: false,
      userId: null,
      displayName: "Traveler",
      stats: emptyStats,
      trips: [],
      pendingInvites: [],
      recentActivity: [],
    };
  }

  const supabase = await createSupabaseServerClient();

  const [{ data: profile }, tripResult, { data: pendingInviteRows }] = await Promise.all([
    supabase.from("profiles").select("full_name").eq("id", user.id).maybeSingle(),
    listUserTripsService(),
    supabase.rpc("get_my_pending_invites"),
  ]);

  const displayName =
    profile?.full_name ||
    (typeof user.user_metadata?.full_name === "string" && user.user_metadata.full_name) ||
    user.email?.split("@")[0] ||
    user.phone ||
    "Traveler";

  const trips = tripResult.trips;
  const tripIds = trips.map((t) => t.id);

  let recentActivity: ActivityLogEntry[] = [];
  if (tripIds.length > 0) {
    const { data: logs, error: logsErr } = await supabase
      .from("activity_logs")
      .select("id, trip_id, actor_id, action, entity_type, entity_id, metadata, created_at")
      .in("trip_id", tripIds)
      .order("created_at", { ascending: false })
      .limit(10);

    if (logsErr) {
      throw mapDatabaseError(logsErr, "Unable to load recent activity.");
    }

    const actorProfiles = await fetchProfilesMap(
      (logs ?? []).map((l) => l.actor_id).filter((id): id is string => Boolean(id))
    );
    const tripNames = new Map(trips.map((t) => [t.id, t.name]));

    recentActivity = (logs ?? []).map((row) => ({
      id: row.id,
      tripId: row.trip_id,
      tripName: tripNames.get(row.trip_id),
      actorId: row.actor_id,
      actorName: row.actor_id ? (actorProfiles.get(row.actor_id)?.fullName ?? "Member") : "System",
      action: row.action,
      entityType: row.entity_type,
      entityId: row.entity_id,
      metadata:
        typeof row.metadata === "object" && row.metadata !== null && !Array.isArray(row.metadata)
          ? (row.metadata as Record<string, unknown>)
          : {},
      createdAt: row.created_at,
    }));
  }

  const stats = {
    totalTrips: trips.length,
    upcomingTrips: trips.filter((t) => t.status === "upcoming").length,
    activeTrips: trips.filter((t) => t.status === "active").length,
    completedTrips: trips.filter((t) => t.status === "completed").length,
    archivedTrips: trips.filter((t) => t.status === "archived").length,
    ownedTrips: trips.filter((t) => t.isOwner).length,
    participatingTrips: trips.filter((t) => !t.isOwner && t.myStatus === "active").length,
  };

  const activeMemberTripIds = new Set(
    trips.filter((t) => t.myStatus === "active").map((t) => t.id)
  );

  const pendingInvites: PendingInviteCard[] = (pendingInviteRows ?? [])
    .filter((inv) => !activeMemberTripIds.has(inv.trip_id))
    .map((inv) => ({
      inviteId: inv.invite_id,
      tripId: inv.trip_id,
      tripName: inv.trip_name,
      originName: inv.origin_name,
      destinationName: inv.destination_name,
      startDate: inv.start_date,
      endDate: inv.end_date,
      expiresAt: inv.expires_at,
      invitedByName: inv.invited_by_name,
    }));

  return {
    configured: true,
    authenticated: true,
    userId: user.id,
    displayName,
    stats,
    trips,
    pendingInvites,
    recentActivity,
  };
}

export async function getTripShellContextService(tripId: string): Promise<TripShellContext> {
  const auth = await requireTripMembership(tripId);
  const supabase = await createSupabaseServerClient();

  const { data: trip, error } = await supabase
    .from("trips")
    .select(
      "id, name, description, origin_name, destination_name, start_date, end_date, base_currency, status, created_by, closed_at"
    )
    .eq("id", tripId)
    .maybeSingle();

  if (error) {
    throw mapDatabaseError(error, "Unable to load trip workspace.");
  }
  if (!trip) {
    throw new AppError("NOT_FOUND", "Trip not found or access denied.", 404);
  }

  return {
    id: trip.id,
    name: trip.name,
    description: trip.description,
    originName: trip.origin_name,
    destinationName: trip.destination_name,
    startDate: trip.start_date,
    endDate: trip.end_date,
    baseCurrency: trip.base_currency,
    status: trip.status,
    createdBy: trip.created_by,
    closedAt: trip.closed_at,
    isOwner: trip.created_by === auth.user.id,
    currentUserRole: auth.role,
    currentUserStatus: auth.status,
  };
}

export async function getTripOverviewService(tripId: string): Promise<TripOverviewData> {
  const trip = await getTripShellContextService(tripId);
  const supabase = await createSupabaseServerClient();

  const [
    { data: memberRows, error: memErr },
    { data: stopRows, error: stopsErr },
    expenseRows,
    { count: activeSettlementCount, error: setErr },
    { data: logRows, error: logsErr },
  ] = await Promise.all([
    supabase
      .from("trip_members")
      .select("user_id, role, status, joined_at")
      .eq("trip_id", tripId)
      .order("joined_at", { ascending: true }),
    supabase
      .from("trip_stops")
      .select("id, name, sequence_order, arrival_at, departure_at")
      .eq("trip_id", tripId)
      .order("sequence_order", { ascending: true })
      .limit(5),
    fetchAllByKeyset(
      (afterId, limit) => {
        let q = supabase
          .from("expenses")
          .select("id, amount_minor")
          .eq("trip_id", tripId)
          .eq("status", "active")
          .order("id", { ascending: true })
          .limit(limit);
        if (afterId) q = q.gt("id", afterId);
        return q;
      },
      { errorMessage: "Unable to load expense summary." }
    ),
    supabase
      .from("settlements")
      .select("id", { count: "exact", head: true })
      .eq("trip_id", tripId)
      .neq("status", "cancelled"),
    supabase
      .from("activity_logs")
      .select("id, trip_id, actor_id, action, entity_type, entity_id, metadata, created_at")
      .eq("trip_id", tripId)
      .order("created_at", { ascending: false })
      .limit(15),
  ]);

  if (memErr) throw mapDatabaseError(memErr, "Unable to load trip members.");
  if (stopsErr) throw mapDatabaseError(stopsErr, "Unable to load itinerary preview.");
  if (setErr) throw mapDatabaseError(setErr, "Unable to check settlement status.");
  if (logsErr) throw mapDatabaseError(logsErr, "Unable to load activity feed.");

  const userIdsToFetch = [
    trip.createdBy,
    ...(memberRows ?? []).map((m) => m.user_id),
    ...(logRows ?? []).map((l) => l.actor_id).filter((id): id is string => Boolean(id)),
  ];
  const profilesMap = await fetchProfilesMap(userIdsToFetch);

  const members = (memberRows ?? []).map((m) => {
    const profile = profilesMap.get(m.user_id);
    return {
      userId: m.user_id,
      fullName: profile?.fullName ?? "Trip Member",
      avatarUrl: profile?.avatarUrl ?? null,
      role: m.role,
      status: m.status,
      joinedAt: m.joined_at,
      isOwner: m.user_id === trip.createdBy,
    };
  });

  const activeExpenses = expenseRows ?? [];
  const totalMinor = activeExpenses.reduce((sum, row) => sum + Number(row.amount_minor), 0);

  const recentActivity: ActivityLogEntry[] = (logRows ?? []).map((row) => ({
    id: row.id,
    tripId: row.trip_id,
    actorId: row.actor_id,
    actorName: row.actor_id ? (profilesMap.get(row.actor_id)?.fullName ?? "Member") : "System",
    action: row.action,
    entityType: row.entity_type,
    entityId: row.entity_id,
    metadata:
      typeof row.metadata === "object" && row.metadata !== null && !Array.isArray(row.metadata)
        ? (row.metadata as Record<string, unknown>)
        : {},
    createdAt: row.created_at,
  }));

  return {
    trip,
    ownerName: profilesMap.get(trip.createdBy)?.fullName ?? "Trip Owner",
    members,
    upcomingStops: (stopRows ?? []).map((s) => ({
      id: s.id,
      name: s.name,
      sequenceOrder: s.sequence_order,
      arrivalAt: s.arrival_at,
      departureAt: s.departure_at,
    })),
    expenseSummary: {
      hasExpenses: activeExpenses.length > 0,
      expenseCount: activeExpenses.length,
      totalMinor,
      currency: trip.baseCurrency,
    },
    canChangeCurrency: isTripCurrencyChangeSafe({
      activeExpenseCount: activeExpenses.length,
      nonCancelledSettlementCount: activeSettlementCount ?? 0,
    }),
    recentActivity,
  };
}

export async function createTripService(
  input: CreateTripInput | Record<string, unknown>
): Promise<{ tripId: string }> {
  const parsed = createTripSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid trip details.",
      400
    );
  }

  await requireAuthenticatedUser();
  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase.rpc("create_trip_with_admin", {
    p_name: parsed.data.name,
    p_description: parsed.data.description,
    p_origin_name: parsed.data.originName,
    p_destination_name: parsed.data.destinationName,
    p_start_date: parsed.data.startDate,
    p_end_date: parsed.data.endDate,
    p_base_currency: parsed.data.baseCurrency as CurrencyCode,
  });

  if (error || !data) {
    throw mapDatabaseError(error, "Unable to create trip.");
  }

  return { tripId: data };
}

export async function updateTripDetailsService(
  input: UpdateTripInput | Record<string, unknown>
): Promise<void> {
  const parsed = updateTripSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid trip update fields.",
      400
    );
  }

  await requireTripAdmin(parsed.data.tripId);
  const supabase = await createSupabaseServerClient();

  const { error } = await supabase.rpc("update_trip_details", {
    p_trip_id: parsed.data.tripId,
    p_name: parsed.data.name,
    p_description: parsed.data.description,
    p_origin_name: parsed.data.originName,
    p_destination_name: parsed.data.destinationName,
    p_start_date: parsed.data.startDate,
    p_end_date: parsed.data.endDate,
    p_base_currency: parsed.data.baseCurrency,
  });

  if (error) {
    throw mapDatabaseError(error, "Unable to update trip details.");
  }
}

export async function transitionTripStatusService(input: {
  tripId: string;
  nextStatus: TripStatus;
}): Promise<void> {
  const parsed = transitionTripStatusSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid lifecycle status.",
      400
    );
  }

  await requireTripAdmin(parsed.data.tripId);
  const supabase = await createSupabaseServerClient();

  const { data: currentTrip, error: fetchErr } = await supabase
    .from("trips")
    .select("status")
    .eq("id", parsed.data.tripId)
    .maybeSingle();

  if (fetchErr) {
    throw mapDatabaseError(fetchErr, "Unable to load trip status.");
  }
  if (!currentTrip) {
    throw new AppError("NOT_FOUND", "Trip not found.", 404);
  }

  if (!isValidTripTransition(currentTrip.status, parsed.data.nextStatus)) {
    throw new AppError(
      "VALIDATION_ERROR",
      `Cannot transition trip from ${currentTrip.status} to ${parsed.data.nextStatus}.`,
      400
    );
  }

  const { error } = await supabase.rpc("transition_trip_status", {
    p_trip_id: parsed.data.tripId,
    p_next_status: parsed.data.nextStatus,
  });

  if (error) {
    throw mapDatabaseError(error, "Unable to change trip status.");
  }
}

export async function deleteTripService(tripId: string): Promise<void> {
  await requireTripAdmin(tripId);
  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase.from("trips").delete().eq("id", tripId).select("id");

  if (error) {
    throw mapDatabaseError(error, "Unable to delete trip.");
  }
  if (!data || data.length === 0) {
    throw new AppError("FORBIDDEN", "Only the trip creator/owner can delete this trip.", 403);
  }
}
