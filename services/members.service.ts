import { requireTripAdmin, requireTripMembership } from "@/lib/auth/authorization";
import { AppError, mapDatabaseError } from "@/lib/errors/db-error";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  leaveOrRemoveMemberSchema,
  rejoinMemberSchema,
  setMemberRoleSchema,
  transferTripOwnershipSchema,
} from "@/lib/validations/members";
import type { MemberRole } from "@/types";

export interface MembershipPeriodItem {
  id: string;
  joinedAt: string;
  leftAt: string | null;
  leaveReason: string | null;
}

export interface TripMemberItem {
  id: string;
  userId: string;
  fullName: string;
  avatarUrl: string | null;
  role: MemberRole;
  status: "active" | "left";
  joinedAt: string;
  leftAt: string | null;
  isOwner: boolean;
  periods: MembershipPeriodItem[];
}

export interface TripInviteItem {
  id: string;
  inviteEmail: string | null;
  status: "pending" | "accepted" | "revoked" | "expired";
  expiresAt: string;
  createdAt: string;
  acceptedAt: string | null;
  revokedAt: string | null;
}

export interface TripMembersWorkspaceData {
  tripId: string;
  tripName: string;
  tripStatus: string;
  ownerId: string;
  currentUserId: string;
  currentUserRole: MemberRole;
  currentUserStatus: "active" | "left";
  isCurrentUserOwner: boolean;
  members: TripMemberItem[];
  invites: TripInviteItem[];
}

export async function getTripMembersWorkspaceService(
  tripId: string
): Promise<TripMembersWorkspaceData> {
  const auth = await requireTripMembership(tripId);
  const supabase = await createSupabaseServerClient();

  const [
    { data: tripRow, error: tripErr },
    { data: memberRows, error: memberErr },
    { data: periodRows, error: periodErr },
  ] = await Promise.all([
    supabase.from("trips").select("id, name, status, created_by").eq("id", tripId).maybeSingle(),
    supabase
      .from("trip_members")
      .select("id, user_id, role, status, joined_at, left_at")
      .eq("trip_id", tripId)
      .order("joined_at", { ascending: true }),
    supabase
      .from("membership_periods")
      .select("id, user_id, joined_at, left_at, leave_reason")
      .eq("trip_id", tripId)
      .order("joined_at", { ascending: true }),
  ]);

  if (tripErr) throw mapDatabaseError(tripErr, "Unable to load trip.");
  if (!tripRow) throw new AppError("NOT_FOUND", "Trip not found.", 404);
  if (memberErr) throw mapDatabaseError(memberErr, "Unable to load trip members.");
  if (periodErr) throw mapDatabaseError(periodErr, "Unable to load membership history.");

  const userIds = Array.from(new Set((memberRows ?? []).map((m) => m.user_id)));
  const profilesMap = new Map<string, { fullName: string; avatarUrl: string | null }>();
  if (userIds.length > 0) {
    const { data: profiles } = await supabase
      .from("profiles")
      .select("id, full_name, avatar_url")
      .in("id", userIds);

    for (const p of profiles ?? []) {
      profilesMap.set(p.id, {
        fullName: p.full_name || "Trip Member",
        avatarUrl: p.avatar_url,
      });
    }
  }

  const periodsByUser = new Map<string, MembershipPeriodItem[]>();
  for (const period of periodRows ?? []) {
    const existing = periodsByUser.get(period.user_id) ?? [];
    existing.push({
      id: period.id,
      joinedAt: period.joined_at,
      leftAt: period.left_at,
      leaveReason: period.leave_reason,
    });
    periodsByUser.set(period.user_id, existing);
  }

  const members: TripMemberItem[] = (memberRows ?? []).map((m) => {
    const profile = profilesMap.get(m.user_id);
    return {
      id: m.id,
      userId: m.user_id,
      fullName: profile?.fullName ?? "Trip Member",
      avatarUrl: profile?.avatarUrl ?? null,
      role: m.role,
      status: m.status,
      joinedAt: m.joined_at,
      leftAt: m.left_at,
      isOwner: m.user_id === tripRow.created_by,
      periods: periodsByUser.get(m.user_id) ?? [],
    };
  });

  // Only Trip Admins can view pending/historical invitations (never selecting invite_token_hash!)
  let invites: TripInviteItem[] = [];
  if (auth.role === "admin" && auth.status === "active") {
    const { data: inviteRows, error: invErr } = await supabase
      .from("trip_invites")
      .select("id, invite_email, status, expires_at, created_at, accepted_at, revoked_at")
      .eq("trip_id", tripId)
      .order("created_at", { ascending: false })
      .limit(25);

    if (invErr) throw mapDatabaseError(invErr, "Unable to load invitations.");

    const nowMs = Date.now();
    invites = (inviteRows ?? []).map((inv) => {
      const effectiveStatus =
        inv.status === "pending" && Date.parse(inv.expires_at) <= nowMs ? "expired" : inv.status;
      return {
        id: inv.id,
        inviteEmail: inv.invite_email,
        status: effectiveStatus,
        expiresAt: inv.expires_at,
        createdAt: inv.created_at,
        acceptedAt: inv.accepted_at,
        revokedAt: inv.revoked_at,
      };
    });
  }

  return {
    tripId: tripRow.id,
    tripName: tripRow.name,
    tripStatus: tripRow.status,
    ownerId: tripRow.created_by,
    currentUserId: auth.user.id,
    currentUserRole: auth.role,
    currentUserStatus: auth.status,
    isCurrentUserOwner: auth.user.id === tripRow.created_by,
    members,
    invites,
  };
}

export async function setMemberRoleService(input: {
  tripId: string;
  targetUserId: string;
  role: MemberRole;
}): Promise<void> {
  const parsed = setMemberRoleSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid member role input.",
      400
    );
  }

  await requireTripAdmin(parsed.data.tripId);
  const supabase = await createSupabaseServerClient();

  const { error } = await supabase.rpc("set_member_role", {
    p_trip_id: parsed.data.tripId,
    p_target_user_id: parsed.data.targetUserId,
    p_role: parsed.data.role,
  });

  if (error) {
    throw mapDatabaseError(error, "Unable to update member role.");
  }
}

export async function leaveOrRemoveMemberService(input: {
  tripId: string;
  targetUserId?: string;
  reason?: string;
}): Promise<void> {
  const parsed = leaveOrRemoveMemberSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid departure parameters.",
      400
    );
  }

  const auth = await requireTripMembership(parsed.data.tripId, { requireActive: true });
  const targetId = parsed.data.targetUserId ?? auth.user.id;

  if (targetId !== auth.user.id) {
    await requireTripAdmin(parsed.data.tripId);
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("leave_trip", {
    p_trip_id: parsed.data.tripId,
    p_target_user_id: targetId,
    p_reason: parsed.data.reason ?? null,
  });

  if (error) {
    throw mapDatabaseError(error, "Unable to update member departure.");
  }
}

export async function rejoinTripMemberService(input: {
  tripId: string;
  targetUserId: string;
}): Promise<void> {
  const parsed = rejoinMemberSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid rejoin parameters.",
      400
    );
  }

  await requireTripAdmin(parsed.data.tripId);
  const supabase = await createSupabaseServerClient();

  const { error } = await supabase.rpc("rejoin_trip", {
    p_trip_id: parsed.data.tripId,
    p_target_user_id: parsed.data.targetUserId,
  });

  if (error) {
    throw mapDatabaseError(error, "Unable to reactivate member.");
  }
}

export async function transferTripOwnershipService(input: {
  tripId: string;
  newOwnerId: string;
}): Promise<void> {
  const parsed = transferTripOwnershipSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid ownership transfer parameters.",
      400
    );
  }

  const auth = await requireTripAdmin(parsed.data.tripId);
  if (parsed.data.newOwnerId === auth.user.id) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Select another active member of this trip to receive ownership.",
      400
    );
  }

  const supabase = await createSupabaseServerClient();

  const [{ data: tripRow, error: tripErr }, { data: targetMember, error: targetErr }] =
    await Promise.all([
      supabase
        .from("trips")
        .select("id, created_by, status")
        .eq("id", parsed.data.tripId)
        .maybeSingle(),
      supabase
        .from("trip_members")
        .select("id, status")
        .eq("trip_id", parsed.data.tripId)
        .eq("user_id", parsed.data.newOwnerId)
        .maybeSingle(),
    ]);

  if (tripErr) throw mapDatabaseError(tripErr, "Unable to verify trip ownership.");
  if (!tripRow) throw new AppError("NOT_FOUND", "Trip not found.", 404);
  if (tripRow.status === "archived") {
    throw new AppError("FORBIDDEN", "Archived trips are read-only.", 403);
  }
  if (tripRow.created_by !== auth.user.id) {
    throw new AppError("FORBIDDEN", "Only the current trip owner can transfer ownership.", 403);
  }
  if (targetErr) throw mapDatabaseError(targetErr, "Unable to verify target member.");
  if (!targetMember || targetMember.status !== "active") {
    throw new AppError(
      "VALIDATION_ERROR",
      "Target recipient must be an active member of this trip.",
      400
    );
  }

  const { error } = await supabase.rpc("transfer_trip_ownership", {
    p_trip_id: parsed.data.tripId,
    p_new_owner_id: parsed.data.newOwnerId,
  });

  if (error) {
    throw mapDatabaseError(error, "Unable to transfer trip ownership.");
  }
}
