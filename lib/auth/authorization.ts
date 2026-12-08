import { cache } from "react";
import { io } from "next/cache";
import type { User } from "@supabase/supabase-js";
import { isSupabaseConfigured } from "@/lib/config/env";
import { AppError, mapDatabaseError } from "@/lib/errors/db-error";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { MemberRole } from "@/types";

export interface TripAuthorizationContext {
  user: User;
  tripId: string;
  role: MemberRole;
  status: "active" | "left";
}

/**
 * Returns the verified authenticated user if Supabase is configured and a valid
 * session exists, or null otherwise.
 *
 * Wrapped in React `cache()` so multiple calls within a single Next.js server
 * request/render pass share one `supabase.auth.getUser()` verification without
 * ever leaking session state across separate requests.
 */
export const getAuthenticatedUser = cache(async (): Promise<User | null> => {
  if (!isSupabaseConfigured()) {
    return null;
  }

  // Supabase Auth's getUser() evaluates session expiry via Date.now() after reading cookies();
  // under Next.js 16.5 cacheComponents + partialPrefetching, await io() defers this check
  // to request time inside the caller's <Suspense> boundary without making the shell dynamic.
  if (!process.env.VITEST) {
    await io();
  }

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    return null;
  }
  return user;
});

/**
 * Requires a verified authenticated Supabase user on the server.
 */
export async function requireAuthenticatedUser(): Promise<User> {
  if (!isSupabaseConfigured()) {
    throw new AppError(
      "CONFIG_MISSING",
      "Supabase environment variables are not configured yet.",
      503
    );
  }

  const user = await getAuthenticatedUser();
  if (!user) {
    throw new AppError("UNAUTHENTICATED", "You must sign in to continue.", 401);
  }
  return user;
}

const getTripMembershipRecord = cache(async (tripId: string): Promise<TripAuthorizationContext> => {
  const user = await requireAuthenticatedUser();
  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase
    .from("trip_members")
    .select("role, status")
    .eq("trip_id", tripId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) {
    throw mapDatabaseError(error, "Unable to verify trip membership.");
  }

  if (!data) {
    throw new AppError("FORBIDDEN", "You do not have access to this trip.", 403);
  }

  return {
    user,
    tripId,
    role: data.role,
    status: data.status,
  };
});

/**
 * Explicitly checks membership in `trip_members` on the server in addition to RLS.
 * Reuses the request-scoped cached membership lookup per `tripId`.
 */
export async function requireTripMembership(
  tripId: string,
  options: { requireActive?: boolean } = {}
): Promise<TripAuthorizationContext> {
  const ctx = await getTripMembershipRecord(tripId);

  if (options.requireActive && ctx.status !== "active") {
    throw new AppError("FORBIDDEN", "Only active trip members can perform this action.", 403);
  }

  return ctx;
}

/**
 * Explicitly requires active Trip Admin authorization on the server.
 */
export async function requireTripAdmin(tripId: string): Promise<TripAuthorizationContext> {
  const ctx = await requireTripMembership(tripId, { requireActive: true });
  if (ctx.role !== "admin") {
    throw new AppError("FORBIDDEN", "Only Trip Administrators can perform this action.", 403);
  }
  return ctx;
}
