import { getAuthenticatedUser } from "@/lib/auth/authorization";
import { HeaderActions, type HeaderUserSummary } from "@/components/layout/header-actions";

function computeInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]?.[0] ?? ""}${parts[1]?.[0] ?? ""}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase() || "TS";
}

export async function ServerHeaderActions() {
  const user = await getAuthenticatedUser();

  if (!user) {
    return <HeaderActions />;
  }

  const metaName =
    (typeof user.user_metadata?.full_name === "string" && user.user_metadata.full_name) ||
    (typeof user.user_metadata?.name === "string" && user.user_metadata.name) ||
    user.email?.split("@")[0] ||
    user.phone ||
    "Traveler";

  const summary: HeaderUserSummary = {
    authenticated: true,
    displayName: metaName,
    subtitle: user.email || user.phone || "Authenticated session",
    initials: computeInitials(metaName),
  };

  return <HeaderActions user={summary} />;
}
