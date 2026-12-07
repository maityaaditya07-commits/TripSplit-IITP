import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import {
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  Compass,
  Globe,
  KeyRound,
  Lock,
  Plus,
  ShieldCheck,
  Sparkles,
  UserCircle2,
} from "lucide-react";
import {
  InteractiveCard,
  PageTransition,
  ScrollFadeIn,
  StaggerContainer,
  StaggerItem,
} from "@/components/motion/primitives";
import { ProfileEditor } from "@/components/profile/profile-editor";
import { PageHeader } from "@/components/shared/page-header";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { getAuthenticatedUser } from "@/lib/auth/authorization";
import { isSupabaseConfigured } from "@/lib/config/env";
import { isGeminiConfigured, isServiceRoleConfigured } from "@/lib/config/env.server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getDashboardDataService } from "@/services/trips.service";

export const metadata: Metadata = {
  title: "Profile",
  robots: { index: false, follow: false },
};

function getInitials(name: string, email: string): string {
  const source = name.trim() || email.trim() || "TS";
  const parts = source.split(/[\s@]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]?.[0] ?? ""}${parts[1]?.[0] ?? ""}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

function formatJoinDate(iso?: string): string | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Intl.DateTimeFormat("en-IN", {
    month: "short",
    year: "numeric",
  }).format(parsed);
}

async function ProfileSessionSection() {
  const supabaseReady = isSupabaseConfigured();

  if (!supabaseReady) {
    return (
      <Card className="overflow-hidden border-white/80">
        <div className="liquid-glass-dark px-6 py-7 text-white sm:px-8">
          <div className="flex flex-col justify-between gap-6 sm:flex-row sm:items-center">
            <div className="flex items-center gap-4">
              <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border border-white/15 bg-white/10 text-blue-400">
                <UserCircle2 className="h-8 w-8" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-medium text-blue-300">
                  Local Preview
                </span>
                <h2 className="text-xl font-bold tracking-tight">Workspace Guest</h2>
                <p className="text-sm text-slate-300">
                  Cloud profile syncing is currently offline in this session.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2.5">
              <Link href="/dashboard">
                <Button size="sm" className="gap-1.5">
                  <span>Open Dashboard</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </Link>
              <Link href="/trips/new">
                <Button
                  variant="outline"
                  size="sm"
                  className="border-white/20 bg-white/10 text-white hover:bg-white/20 hover:text-white"
                >
                  Trip Builder
                </Button>
              </Link>
            </div>
          </div>
        </div>
      </Card>
    );
  }

  const user = await getAuthenticatedUser();
  if (!user) {
    return (
      <Card className="overflow-hidden border-white/80">
        <div className="liquid-glass-dark px-6 py-7 text-white sm:px-8">
          <div className="flex flex-col justify-between gap-6 sm:flex-row sm:items-center">
            <div className="flex items-center gap-4">
              <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border border-white/15 bg-white/10 text-blue-400">
                <UserCircle2 className="h-8 w-8" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-500/20 px-2.5 py-0.5 text-[11px] font-medium text-blue-300">
                  Not Signed In
                </span>
                <h2 className="text-xl font-bold tracking-tight">Sign in to your TripSplit ID</h2>
                <p className="text-sm text-slate-300">
                  Access your synced trips, group settlements, and personal profile preferences.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2.5">
              <Link href="/login?next=/profile">
                <Button size="sm">Sign In</Button>
              </Link>
              <Link href="/signup?next=/profile">
                <Button
                  variant="outline"
                  size="sm"
                  className="border-white/20 bg-white/10 text-white hover:bg-white/20 hover:text-white"
                >
                  Create Account
                </Button>
              </Link>
            </div>
          </div>
        </div>
      </Card>
    );
  }

  const supabase = await createSupabaseServerClient();
  const [{ data: profile }, dashboard] = await Promise.all([
    supabase.from("profiles").select("full_name").eq("id", user.id).maybeSingle(),
    getDashboardDataService().catch(() => null),
  ]);

  const initialFullName =
    profile?.full_name ||
    (typeof user.user_metadata?.full_name === "string" ? user.user_metadata.full_name : "") ||
    (typeof user.user_metadata?.name === "string" ? user.user_metadata.name : "");

  const email = user.email ?? "";
  const phone = user.phone ?? "";
  const providers = Array.isArray(user.app_metadata?.providers)
    ? user.app_metadata.providers.filter((p): p is string => typeof p === "string")
    : [];

  const initials = getInitials(initialFullName, email);
  const joinedLabel = formatJoinDate(user.created_at);
  const stats = dashboard?.stats;

  return (
    <div className="space-y-6">
      {/* Editorial Obsidian & Blue Liquid Glass Identity Hero */}
      <Card className="overflow-hidden border-white/85">
        <div className="liquid-glass-dark relative overflow-hidden px-6 py-7 text-white sm:px-8">
          <div
            className="pointer-events-none absolute -top-24 -right-24 h-64 w-64 rounded-full bg-blue-600/20 blur-3xl"
            aria-hidden="true"
          />
          <div className="relative flex flex-col justify-between gap-6 sm:flex-row sm:items-center">
            <div className="flex min-w-0 items-center gap-4">
              <Avatar
                initials={initials}
                size="lg"
                className="h-16 w-16 bg-blue-600 text-lg font-bold text-white ring-2 ring-white/25"
              />
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-500/20 px-2.5 py-0.5 text-[11px] font-medium text-blue-300">
                    <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                    <span>Verified Traveler</span>
                  </span>
                  {joinedLabel ? (
                    <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                      <CalendarDays className="h-3 w-3" aria-hidden="true" />
                      <span>Member since {joinedLabel}</span>
                    </span>
                  ) : null}
                </div>
                <h2 className="truncate text-xl font-bold tracking-tight sm:text-2xl">
                  {initialFullName || "TripSplit Traveler"}
                </h2>
                <p className="truncate text-sm text-slate-300">
                  {email || phone || "Signed-in account"}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap gap-2">
              <Link href="/trips">
                <Button
                  variant="outline"
                  size="sm"
                  className="border-white/20 bg-white/10 text-white hover:bg-white/20 hover:text-white"
                >
                  My Trips
                </Button>
              </Link>
              <Link href="/trips/new">
                <Button size="sm" className="gap-1.5">
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>New Trip</span>
                </Button>
              </Link>
            </div>
          </div>
        </div>

        {/* Real Participation Metrics Strip */}
        {stats ? (
          <StaggerContainer className="grid grid-cols-2 divide-x divide-y divide-slate-200/70 bg-white/60 sm:grid-cols-4 sm:divide-y-0">
            <StaggerItem className="px-5 py-4">
              <span className="block text-[11px] font-medium text-slate-500">Total Trips</span>
              <span className="mt-0.5 block font-mono text-xl font-bold text-zinc-950 tabular-nums">
                {stats.totalTrips}
              </span>
            </StaggerItem>
            <StaggerItem className="px-5 py-4">
              <span className="block text-[11px] font-medium text-slate-500">Active Now</span>
              <span className="mt-0.5 block font-mono text-xl font-bold text-blue-600 tabular-nums">
                {stats.activeTrips}
              </span>
            </StaggerItem>
            <StaggerItem className="px-5 py-4">
              <span className="block text-[11px] font-medium text-slate-500">Trips Owned</span>
              <span className="mt-0.5 block font-mono text-xl font-bold text-zinc-950 tabular-nums">
                {stats.ownedTrips}
              </span>
            </StaggerItem>
            <StaggerItem className="px-5 py-4">
              <span className="block text-[11px] font-medium text-slate-500">Completed</span>
              <span className="mt-0.5 block font-mono text-xl font-bold text-emerald-600 tabular-nums">
                {stats.completedTrips}
              </span>
            </StaggerItem>
          </StaggerContainer>
        ) : null}
      </Card>

      {/* Editable Identity Card */}
      <ScrollFadeIn>
        <Card>
          <CardHeader>
            <CardTitle>Personal Details</CardTitle>
            <CardDescription>
              Keep your display name up to date so friends recognize your splits and settlements.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ProfileEditor
              initialFullName={initialFullName}
              email={email}
              phone={phone}
              providers={providers}
            />
          </CardContent>
        </Card>
      </ScrollFadeIn>
    </div>
  );
}

export default function ProfilePage() {
  const supabaseReady = isSupabaseConfigured();
  const serviceRoleReady = isServiceRoleConfigured();
  const geminiReady = isGeminiConfigured();

  return (
    <PageTransition className="space-y-6">
      <PageHeader
        eyebrow="Account"
        title="Profile & Preferences"
        description="Manage your traveler identity, security shortcuts, and workspace connection status."
      />

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left / Main Identity & Activity Column */}
        <div className="min-w-0 space-y-6 lg:col-span-7">
          <Suspense fallback={<Skeleton className="h-80 w-full rounded-2xl" />}>
            <ProfileSessionSection />
          </Suspense>
        </div>

        {/* Right Column: Security Shortcuts & Workspace Status */}
        <div className="min-w-0 space-y-6 lg:col-span-5">
          <ScrollFadeIn delay={0.05}>
            <InteractiveCard className="rounded-2xl">
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Lock className="h-4 w-4 text-blue-600" aria-hidden="true" />
                    <span>Security &amp; Shortcuts</span>
                  </CardTitle>
                  <CardDescription>
                    Manage credentials and jump to key areas of your travel workspace.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-2.5">
                  <Link
                    href="/reset-password"
                    className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-white/75 px-3.5 py-3 text-sm font-medium text-zinc-950 transition-colors hover:bg-white"
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <KeyRound className="h-4 w-4 text-blue-600" aria-hidden="true" />
                      <span>Update Password</span>
                    </span>
                    <ArrowRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
                  </Link>

                  <Link
                    href="/forgot-password"
                    className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-white/75 px-3.5 py-3 text-sm font-medium text-zinc-950 transition-colors hover:bg-white"
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <ShieldCheck className="h-4 w-4 text-zinc-900" aria-hidden="true" />
                      <span>Password Recovery</span>
                    </span>
                    <ArrowRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
                  </Link>

                  <Link
                    href="/dashboard"
                    className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-white/75 px-3.5 py-3 text-sm font-medium text-zinc-950 transition-colors hover:bg-white"
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <Compass className="h-4 w-4 text-blue-600" aria-hidden="true" />
                      <span>Workspace Dashboard</span>
                    </span>
                    <ArrowRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
                  </Link>
                </CardContent>
              </Card>
            </InteractiveCard>
          </ScrollFadeIn>

          <ScrollFadeIn delay={0.1}>
            <Card>
              <CardHeader>
                <CardTitle>Workspace Services</CardTitle>
                <CardDescription>
                  Live status of cloud synchronization, private group security, and map services.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/75 bg-white/75 px-3.5 py-3">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Globe className="h-4 w-4 shrink-0 text-blue-600" aria-hidden="true" />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-zinc-950">Cloud Sync</p>
                      <p className="text-xs text-slate-500">Live itinerary &amp; expense sync</p>
                    </div>
                  </div>
                  <Badge
                    variant={supabaseReady ? "success" : "secondary"}
                    className="shrink-0 gap-1"
                  >
                    {supabaseReady ? (
                      <>
                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                        <span>Connected</span>
                      </>
                    ) : (
                      <span>Offline</span>
                    )}
                  </Badge>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/75 bg-white/75 px-3.5 py-3">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <ShieldCheck className="h-4 w-4 shrink-0 text-zinc-900" aria-hidden="true" />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-zinc-950">Group Protection</p>
                      <p className="text-xs text-slate-500">
                        Invite verification &amp; private access
                      </p>
                    </div>
                  </div>
                  <Badge variant={serviceRoleReady ? "success" : "secondary"} className="shrink-0">
                    {serviceRoleReady ? "Active" : "Standard"}
                  </Badge>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/75 bg-white/75 px-3.5 py-3">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Sparkles className="h-4 w-4 shrink-0 text-blue-600" aria-hidden="true" />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-zinc-950">Smart Travel Tips</p>
                      <p className="text-xs text-slate-500">Optional destination recommendations</p>
                    </div>
                  </div>
                  <Badge variant={geminiReady ? "success" : "secondary"} className="shrink-0">
                    {geminiReady ? "Enabled" : "Optional"}
                  </Badge>
                </div>
              </CardContent>
            </Card>
          </ScrollFadeIn>
        </div>
      </div>
    </PageTransition>
  );
}
