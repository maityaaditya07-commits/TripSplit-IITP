import { requireAuthenticatedUser, requireTripAdmin } from "@/lib/auth/authorization";
import { isSupabaseConfigured } from "@/lib/config/env";
import { AppError, mapDatabaseError } from "@/lib/errors/db-error";
import {
  createInviteInputSchema,
  generateInvitationTokenPair,
  hashInvitationToken,
  rawInviteTokenSchema,
} from "@/lib/security/tokens";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { uuidSchema } from "@/lib/validations/common";

export interface InvitePreview {
  configured: boolean;
  status: "pending" | "accepted" | "revoked" | "expired" | "invalid";
  tripId: string | null;
  tripName: string | null;
  originName: string | null;
  destinationName: string | null;
  startDate: string | null;
  endDate: string | null;
  expiresAt: string | null;
  requiresEmailMatch: boolean;
}

/**
 * Generates a single-use cryptographic invitation link for an admin-owned trip.
 * Only the SHA-256 hash is persisted in PostgreSQL.
 */
export async function createTripInviteService(input: {
  tripId: string;
  inviteEmail?: string | null;
  expiresInHours?: number;
}): Promise<{ inviteId: string; rawToken: string; expiresAt: string }> {
  const parsed = createInviteInputSchema.parse(input);
  await requireTripAdmin(parsed.tripId);

  const { rawToken, tokenHash } = generateInvitationTokenPair();
  const expiresAt = new Date(Date.now() + parsed.expiresInHours * 60 * 60 * 1000).toISOString();

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("create_trip_invite", {
    p_trip_id: parsed.tripId,
    p_token_hash: tokenHash,
    p_invite_email: parsed.inviteEmail ?? null,
    p_expires_at: expiresAt,
  });

  if (error || !data) {
    throw mapDatabaseError(error, "Unable to create trip invitation.");
  }

  return {
    inviteId: data,
    rawToken,
    expiresAt,
  };
}

/**
 * Resolves minimal non-sensitive preview metadata for an invitation token.
 * Never exposes member lists, emails, or stored hashes.
 */
export async function getTripInvitePreviewService(rawToken: string): Promise<InvitePreview> {
  if (!isSupabaseConfigured()) {
    return {
      configured: false,
      status: "invalid",
      tripId: null,
      tripName: null,
      originName: null,
      destinationName: null,
      startDate: null,
      endDate: null,
      expiresAt: null,
      requiresEmailMatch: false,
    };
  }

  const parsedToken = rawInviteTokenSchema.safeParse(rawToken);
  if (!parsedToken.success) {
    return {
      configured: true,
      status: "invalid",
      tripId: null,
      tripName: null,
      originName: null,
      destinationName: null,
      startDate: null,
      endDate: null,
      expiresAt: null,
      requiresEmailMatch: false,
    };
  }

  const tokenHash = hashInvitationToken(parsedToken.data);
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("get_trip_invite_preview", {
    p_token_hash: tokenHash,
  });

  if (error) {
    throw mapDatabaseError(error, "Unable to inspect invitation.");
  }

  const row = data?.[0];
  if (!row) {
    return {
      configured: true,
      status: "invalid",
      tripId: null,
      tripName: null,
      originName: null,
      destinationName: null,
      startDate: null,
      endDate: null,
      expiresAt: null,
      requiresEmailMatch: false,
    };
  }

  const status =
    row.invite_status === "pending" ||
    row.invite_status === "accepted" ||
    row.invite_status === "revoked" ||
    row.invite_status === "expired"
      ? row.invite_status
      : "invalid";

  return {
    configured: true,
    status,
    tripId: row.trip_id,
    tripName: row.trip_name,
    originName: row.origin_name,
    destinationName: row.destination_name,
    startDate: row.start_date,
    endDate: row.end_date,
    expiresAt: row.expires_at,
    requiresEmailMatch: row.requires_email_match,
  };
}

/**
 * Validates and consumes a raw invitation token server-side via atomic PostgreSQL RPC.
 */
export async function acceptTripInviteService(rawToken: string): Promise<{ tripId: string }> {
  const token = rawInviteTokenSchema.safeParse(rawToken);
  if (!token.success) {
    throw new AppError("VALIDATION_ERROR", "Invalid invitation token.", 400);
  }

  await requireAuthenticatedUser();

  const tokenHash = hashInvitationToken(token.data);
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("accept_trip_invite", {
    p_token_hash: tokenHash,
  });

  if (error || !data) {
    throw mapDatabaseError(error, "Unable to accept invitation.");
  }

  return { tripId: data };
}

/**
 * Accepts an email-targeted pending invitation directly from the authenticated dashboard.
 */
export async function acceptEmailInviteService(inviteId: string): Promise<{ tripId: string }> {
  const parsedId = uuidSchema.safeParse(inviteId);
  if (!parsedId.success) {
    throw new AppError("VALIDATION_ERROR", "Invalid invitation identifier.", 400);
  }

  await requireAuthenticatedUser();
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("accept_email_invite", {
    p_invite_id: parsedId.data,
  });

  if (error || !data) {
    throw mapDatabaseError(error, "Unable to accept invitation.");
  }

  return { tripId: data };
}

export async function revokeTripInviteService(tripId: string, inviteId: string): Promise<void> {
  await requireTripAdmin(tripId);
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("revoke_trip_invite", {
    p_invite_id: inviteId,
  });

  if (error) {
    throw mapDatabaseError(error, "Unable to revoke invitation.");
  }
}
