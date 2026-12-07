import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { requireSupabasePublicEnv } from "@/lib/config/env";
import { requireServiceRoleKey } from "@/lib/config/env.server";
import type { Database } from "@/types/database";

if (typeof window !== "undefined") {
  throw new Error("lib/supabase/admin.ts must never be imported in client-side code.");
}

/**
 * Strictly server-only Supabase admin client using SUPABASE_SERVICE_ROLE_KEY.
 * Bypasses RLS — use ONLY for verified system tasks (e.g. demo seed or integration test setup),
 * never for normal user-triggered mutations.
 */
export function createSupabaseAdminClient(): SupabaseClient<Database> {
  const { url } = requireSupabasePublicEnv();
  const serviceRoleKey = requireServiceRoleKey();

  return createClient<Database>(url, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
