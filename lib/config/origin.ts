import { headers } from "next/headers";
import { publicEnv } from "@/lib/config/env";

/**
 * Resolves the active request origin (Vercel / custom domain / localhost),
 * falling back to NEXT_PUBLIC_APP_URL outside a Next.js request context.
 */
export async function getAppOrigin(): Promise<string> {
  try {
    const h = await headers();
    const host = h.get("x-forwarded-host")?.split(",")[0]?.trim() || h.get("host")?.trim();
    if (host) {
      const proto =
        h.get("x-forwarded-proto")?.split(",")[0]?.trim() ||
        (host.startsWith("localhost") || host.startsWith("127.0.0.1") ? "http" : "https");
      return `${proto}://${host}`;
    }
  } catch {
    // Outside a Next.js request context (e.g., unit tests), fall back to NEXT_PUBLIC_APP_URL.
  }
  return publicEnv.NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
}
