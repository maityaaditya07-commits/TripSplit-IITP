import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AlertCircle, LogIn, Map, Plus } from "lucide-react";
import { PageTransition, StaggerContainer, StaggerItem } from "@/components/motion/primitives";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { StageNotice } from "@/components/shared/stage-notice";
import { WorkspaceSkeleton } from "@/components/shared/workspace-skeleton";
import { TripCard } from "@/components/trips/trip-card";
import { Button } from "@/components/ui/button";
import { tripStatusSchema } from "@/lib/validations/trips";
import { cn } from "@/lib/utils";
import { listUserTripsService } from "@/services/trips.service";
import type { TripStatus } from "@/types";

export const metadata: Metadata = {
  title: "Trips",
};

const FILTER_OPTIONS: ReadonlyArray<{ label: string; value?: TripStatus }> = [
  { label: "All Trips" },
  { label: "Upcoming", value: "upcoming" },
  { label: "Active", value: "active" },
  { label: "Completed", value: "completed" },
  { label: "Archived", value: "archived" },
];

async function TripsListContent({
  searchParamsPromise,
}: {
  searchParamsPromise: Promise<{ status?: string }>;
}) {
  const params = await searchParamsPromise;
  const parsedStatus = params.status ? tripStatusSchema.safeParse(params.status) : null;
  const activeFilter = parsedStatus?.success ? parsedStatus.data : undefined;

  let result;
  try {
    result = await listUserTripsService(activeFilter);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unable to load trips.";
    return (
      <div
        role="alert"
        className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900"
      >
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
        <span>{message}</span>
      </div>
    );
  }

  if (!result.configured) {
    return (
      <StageNotice
        tone="blue"
        title="Workspace Sync Unavailable"
        description="Live trip syncing is currently offline. Connect your workspace service to list and manage group trips."
      />
    );
  }

  if (!result.authenticated) {
    return (
      <EmptyState
        icon={<LogIn className="h-6 w-6" aria-hidden="true" />}
        title="Sign in to view your trips"
        description="Your collaborative trips are private to invited members and require an active session."
        action={
          <Link href="/login?next=/trips">
            <Button>Sign In</Button>
          </Link>
        }
      />
    );
  }

  return (
    <div className="space-y-5">
      <div
        className="flex flex-wrap items-center gap-1.5"
        role="navigation"
        aria-label="Trip status filter"
      >
        {FILTER_OPTIONS.map((opt) => {
          const isSelected = activeFilter === opt.value;
          const href = opt.value ? `/trips?status=${opt.value}` : "/trips";
          return (
            <Link
              key={opt.label}
              href={href}
              className={cn(
                "rounded-full border px-3.5 py-1.5 text-xs font-medium transition-all duration-200",
                isSelected
                  ? "border-zinc-950 bg-zinc-950 text-white shadow-[0_4px_12px_-4px_rgba(9,9,11,0.4)]"
                  : "border-white/85 bg-white/75 text-slate-600 backdrop-blur-md hover:bg-white hover:text-zinc-950"
              )}
            >
              {opt.label}
            </Link>
          );
        })}
      </div>

      {result.trips.length === 0 ? (
        <EmptyState
          icon={<Map className="h-6 w-6" aria-hidden="true" />}
          title={activeFilter ? `No ${activeFilter} trips` : "No trips created yet"}
          description={
            activeFilter
              ? "Try switching filters or create a new collaborative trip."
              : "Create your first trip or open a group invitation link from a trip administrator."
          }
          action={
            <Link href="/trips/new">
              <Button>Plan a Trip</Button>
            </Link>
          }
          secondaryAction={
            activeFilter ? (
              <Link href="/trips">
                <Button variant="outline">Show All Trips</Button>
              </Link>
            ) : undefined
          }
        />
      ) : (
        <StaggerContainer onScroll className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {result.trips.map((trip) => (
            <StaggerItem key={trip.id} className="h-full">
              <TripCard trip={trip} />
            </StaggerItem>
          ))}
        </StaggerContainer>
      )}
    </div>
  );
}

export default function TripsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  return (
    <PageTransition className="space-y-6">
      <PageHeader
        eyebrow="Itineraries"
        title="Trips"
        description="Browse upcoming, active, completed, and archived group trips."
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
        <TripsListContent searchParamsPromise={searchParams} />
      </Suspense>
    </PageTransition>
  );
}
