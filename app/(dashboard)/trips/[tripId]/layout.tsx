import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft, Calendar, Coins, MapPin, ShieldAlert } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { WorkspaceSkeleton } from "@/components/shared/workspace-skeleton";
import { TripStatusBadge } from "@/components/trips/trip-status-badge";
import { TripWorkspaceNav } from "@/components/trips/trip-workspace-nav";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { isSupabaseConfigured } from "@/lib/config/env";
import { uuidSchema } from "@/lib/validations/common";
import { getTripShellContextService } from "@/services/trips.service";

// Membership-gated subtree intentionally withholds {children} when access is denied or unconfigured.
export const instant = false;

async function TripShellLoader({
  paramsPromise,
  children,
}: {
  paramsPromise: Promise<{ tripId: string }>;
  children: React.ReactNode;
}) {
  const { tripId } = await paramsPromise;
  if (!isSupabaseConfigured()) {
    return (
      <Card>
        <CardHeader>
          <h1 className="text-lg font-semibold tracking-tight text-slate-900">
            Trip Workspace Unavailable
          </h1>
        </CardHeader>
        <CardContent className="space-y-3 text-sm text-slate-600">
          <p>Connect your workspace sync service to access live trip details.</p>
          <Link href="/dashboard">
            <Button variant="outline" size="sm">
              Back to Dashboard
            </Button>
          </Link>
        </CardContent>
      </Card>
    );
  }

  if (!uuidSchema.safeParse(tripId).success) {
    return (
      <Card>
        <CardHeader>
          <h1 className="text-lg font-semibold tracking-tight text-slate-900">
            Invalid Trip Identifier
          </h1>
        </CardHeader>
        <CardContent className="space-y-3 text-sm text-slate-600">
          <p>The requested trip link is malformed.</p>
          <Link href="/trips">
            <Button variant="outline" size="sm">
              Return to Trips
            </Button>
          </Link>
        </CardContent>
      </Card>
    );
  }

  let trip;
  try {
    trip = await getTripShellContextService(tripId);
  } catch (err) {
    const message = err instanceof Error ? err.message : "You do not have access to this trip.";
    return (
      <Card>
        <CardHeader>
          <h1 className="inline-flex items-center gap-2 text-lg font-semibold tracking-tight text-red-700">
            <ShieldAlert className="h-5 w-5" aria-hidden="true" />
            <span>Trip Access Restricted</span>
          </h1>
        </CardHeader>
        <CardContent className="space-y-3 text-sm text-slate-600">
          <p>{message}</p>
          <div className="flex flex-wrap gap-2">
            <Link href="/trips">
              <Button variant="outline" size="sm">
                My Trips
              </Button>
            </Link>
            <Link href="/login">
              <Button size="sm">Sign In</Button>
            </Link>
          </div>
        </CardContent>
      </Card>
    );
  }

  const isAdmin = trip.currentUserRole === "admin" && trip.currentUserStatus === "active";

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Trip Workspace"
        title={trip.name}
        description={trip.description || `${trip.originName} → ${trip.destinationName}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <TripStatusBadge status={trip.status} />
            <Badge variant="outline" className="gap-1 font-mono">
              <Coins className="h-3 w-3 text-slate-500" aria-hidden="true" />
              <span>{trip.baseCurrency}</span>
            </Badge>
            <Link href="/trips">
              <Button variant="outline" size="sm" className="gap-1.5">
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Trips</span>
              </Button>
            </Link>
          </div>
        }
      />

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-600">
        <span className="inline-flex items-center gap-1.5 font-medium text-zinc-900">
          <MapPin className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
          <span>
            {trip.originName} → {trip.destinationName}
          </span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Calendar className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
          <span>
            {trip.startDate} to {trip.endDate}
          </span>
        </span>
        {trip.currentUserStatus === "left" ? (
          <Badge variant="secondary">Departed · Read-only history</Badge>
        ) : null}
      </div>

      <TripWorkspaceNav tripId={trip.id} isAdmin={isAdmin} />

      <div>{children}</div>
    </div>
  );
}

export default function TripWorkspaceLayout({
  params,
  children,
}: {
  params: Promise<{ tripId: string }>;
  children: React.ReactNode;
}) {
  return (
    <Suspense fallback={<WorkspaceSkeleton />}>
      <TripShellLoader paramsPromise={params}>{children}</TripShellLoader>
    </Suspense>
  );
}
