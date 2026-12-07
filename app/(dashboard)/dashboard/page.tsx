import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AlertCircle, Compass, LogIn, Plus, Users } from "lucide-react";
import { PendingInvitesList } from "@/components/dashboard/pending-invites-list";
import {
  InteractiveCard,
  PageTransition,
  ScrollFadeIn,
  StaggerContainer,
  StaggerItem,
} from "@/components/motion/primitives";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { StageNotice } from "@/components/shared/stage-notice";
import { WorkspaceSkeleton } from "@/components/shared/workspace-skeleton";
import { ActivityFeed } from "@/components/trips/activity-feed";
import { TripCard } from "@/components/trips/trip-card";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getDashboardDataService } from "@/services/trips.service";

export const metadata: Metadata = {
  title: "Dashboard",
};

async function DashboardContent() {
  let snapshot;
  try {
    snapshot = await getDashboardDataService();
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unable to load your dashboard right now.";
    return (
      <div
        role="alert"
        className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900"
      >
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
        <div>
          <p className="font-semibold">Dashboard unavailable</p>
          <p className="mt-1 text-xs">{message}</p>
        </div>
      </div>
    );
  }

  if (!snapshot.configured) {
    return (
      <div className="space-y-6">
        <StageNotice
          tone="blue"
          title="Live Workspace Offline"
          description="Connect your account backend service to load synced trips, invitations, and live group updates."
        />
        <EmptyState
          icon={<Compass className="h-6 w-6" aria-hidden="true" />}
          title="Connect your workspace to load trips"
          description="Check connection status on your Profile page, or explore the Trip Builder layout."
          action={
            <Link href="/profile">
              <Button>View Account &amp; Status</Button>
            </Link>
          }
          secondaryAction={
            <Link href="/trips/new">
              <Button variant="outline">View Trip Builder</Button>
            </Link>
          }
        />
      </div>
    );
  }

  if (!snapshot.authenticated) {
    return (
      <EmptyState
        icon={<LogIn className="h-6 w-6" aria-hidden="true" />}
        title="Sign in to view your group trips"
        description="Authenticate with Google, Mobile OTP, or Email to create trips, accept invitations, and collaborate with your group."
        action={
          <Link href="/login?next=/dashboard">
            <Button>Sign In</Button>
          </Link>
        }
        secondaryAction={
          <Link href="/signup?next=/dashboard">
            <Button variant="outline">Create Account</Button>
          </Link>
        }
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <p className="text-sm font-medium text-slate-600">
          Welcome back, <span className="font-semibold text-slate-900">{snapshot.displayName}</span>
        </p>
      </div>

      {/* Summary Metrics */}
      <StaggerContainer className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StaggerItem className="min-w-0">
          <InteractiveCard className="rounded-xl">
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Total Trips</CardDescription>
                <CardTitle className="font-mono text-2xl tabular-nums">
                  {snapshot.stats.totalTrips}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-slate-500">
                {snapshot.stats.ownedTrips} owned · {snapshot.stats.participatingTrips} joined
              </CardContent>
            </Card>
          </InteractiveCard>
        </StaggerItem>

        <StaggerItem className="min-w-0">
          <InteractiveCard className="rounded-xl">
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Active Trips</CardDescription>
                <CardTitle className="font-mono text-2xl text-emerald-700 tabular-nums">
                  {snapshot.stats.activeTrips}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-slate-500">
                Currently underway with active members
              </CardContent>
            </Card>
          </InteractiveCard>
        </StaggerItem>

        <StaggerItem className="min-w-0">
          <InteractiveCard className="rounded-2xl">
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Upcoming</CardDescription>
                <CardTitle className="font-mono text-2xl text-blue-600 tabular-nums">
                  {snapshot.stats.upcomingTrips}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-slate-500">
                Scheduled & open for planning
              </CardContent>
            </Card>
          </InteractiveCard>
        </StaggerItem>

        <StaggerItem className="min-w-0">
          <InteractiveCard className="rounded-2xl">
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Completed</CardDescription>
                <CardTitle className="font-mono text-2xl text-zinc-900 tabular-nums">
                  {snapshot.stats.completedTrips}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-slate-500">
                {snapshot.stats.archivedTrips} archived in history
              </CardContent>
            </Card>
          </InteractiveCard>
        </StaggerItem>
      </StaggerContainer>

      {/* Pending Email Invitations */}
      <PendingInvitesList invites={snapshot.pendingInvites} />

      {/* Trips + Recent Activity */}
      <ScrollFadeIn className="grid gap-6 lg:grid-cols-12">
        <div className="min-w-0 space-y-4 lg:col-span-8">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-zinc-950">Your Trips</h2>
            <Link href="/trips" className="text-xs font-medium text-blue-600 hover:underline">
              View all trips →
            </Link>
          </div>

          {snapshot.trips.length === 0 ? (
            <EmptyState
              icon={<Users className="h-6 w-6" aria-hidden="true" />}
              title="Create your first trip or join via an invite link"
              description="Plan multi-stop itineraries, invite friends with single-use links, and track membership periods accurately from day one."
              action={
                <Link href="/trips/new">
                  <Button>Plan Your First Trip</Button>
                </Link>
              }
            />
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {snapshot.trips.slice(0, 4).map((trip) => (
                <TripCard key={trip.id} trip={trip} />
              ))}
            </div>
          )}
        </div>

        <Card className="min-w-0 lg:col-span-4">
          <CardHeader>
            <CardTitle>Recent Activity</CardTitle>
            <CardDescription>Server-verified events across your trips</CardDescription>
          </CardHeader>
          <CardContent>
            <ActivityFeed entries={snapshot.recentActivity} showTripName />
          </CardContent>
        </Card>
      </ScrollFadeIn>
    </div>
  );
}

export default function DashboardPage() {
  return (
    <PageTransition className="space-y-6">
      <PageHeader
        eyebrow="Workspace"
        title="Dashboard"
        description="Coordinate multi-stop group itineraries, manage collaborators, and keep trip activity in sync."
        actions={
          <Link href="/trips/new">
            <Button size="sm" className="gap-1.5">
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Plan a Trip</span>
            </Button>
          </Link>
        }
      />

      <Suspense fallback={<WorkspaceSkeleton />}>
        <DashboardContent />
      </Suspense>
    </PageTransition>
  );
}
