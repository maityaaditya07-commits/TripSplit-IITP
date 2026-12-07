import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Crown, MapPin, Receipt, Shield, Users } from "lucide-react";
import { PageTransition } from "@/components/motion/primitives";
import { ActivityFeed } from "@/components/trips/activity-feed";
import { TripOverviewControls } from "@/components/trips/trip-overview-controls";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { formatMinorCurrency } from "@/lib/utils";
import { getTripOverviewService } from "@/services/trips.service";

export const metadata: Metadata = {
  title: "Trip Overview",
};

export const instant = false;

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]?.[0] ?? ""}${parts[1]?.[0] ?? ""}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase() || "TM";
}

async function TripOverviewContent({
  paramsPromise,
}: {
  paramsPromise: Promise<{ tripId: string }>;
}) {
  const { tripId } = await paramsPromise;
  const data = await getTripOverviewService(tripId);

  return (
    <div className="space-y-6">
      {/* Admin Edit & Lifecycle Controls */}
      <TripOverviewControls trip={data.trip} canChangeCurrency={data.canChangeCurrency} />

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left Column: Details, Itinerary Preview & Expense Summary */}
        <div className="min-w-0 space-y-6 lg:col-span-7">
          <Card>
            <CardHeader>
              <CardTitle>Trip Summary</CardTitle>
              <CardDescription>
                Owned by <span className="font-medium text-slate-700">{data.ownerName}</span>
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 text-xs sm:grid-cols-2">
              <div className="rounded-lg border border-slate-100 bg-slate-50/70 p-3">
                <span className="block text-[10px] font-medium text-slate-400 uppercase">
                  Route Corridor
                </span>
                <span className="mt-1 block font-semibold text-slate-900">
                  {data.trip.originName} → {data.trip.destinationName}
                </span>
              </div>
              <div className="rounded-lg border border-slate-100 bg-slate-50/70 p-3">
                <span className="block text-[10px] font-medium text-slate-400 uppercase">
                  Schedule
                </span>
                <span className="mt-1 block font-semibold text-slate-900">
                  {data.trip.startDate} to {data.trip.endDate}
                </span>
              </div>
            </CardContent>
          </Card>

          {/* Upcoming Itinerary Stops (real DB rows only) */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <div>
                <CardTitle>Itinerary Snapshot</CardTitle>
                <CardDescription>Planned multi-stop destinations</CardDescription>
              </div>
              <Link href={`/trips/${tripId}/itinerary`}>
                <Button variant="outline" size="sm">
                  Itinerary
                </Button>
              </Link>
            </CardHeader>
            <CardContent>
              {data.upcomingStops.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-xs text-slate-500">
                  <MapPin className="mx-auto mb-1.5 h-4 w-4 text-slate-400" aria-hidden="true" />
                  <p>No itinerary stops recorded yet. Add stops and travel modes in Itinerary.</p>
                </div>
              ) : (
                <ol className="space-y-2">
                  {data.upcomingStops.map((stop, idx) => (
                    <li
                      key={stop.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-slate-100 bg-slate-50/60 px-3 py-2 text-xs"
                    >
                      <span className="font-medium text-slate-900">
                        {idx + 1}. {stop.name}
                      </span>
                      {stop.arrivalAt ? (
                        <span className="text-slate-500">{stop.arrivalAt.slice(0, 10)}</span>
                      ) : null}
                    </li>
                  ))}
                </ol>
              )}
            </CardContent>
          </Card>

          {/* Expense Summary ONLY when actual expenses exist */}
          {data.expenseSummary.hasExpenses ? (
            <Card>
              <CardHeader className="flex flex-row items-center justify-between gap-2">
                <div>
                  <CardTitle className="inline-flex items-center gap-2">
                    <Receipt className="h-4 w-4 text-blue-600" aria-hidden="true" />
                    <span>Recorded Expenses</span>
                  </CardTitle>
                  <CardDescription>Total recorded expenses for this trip</CardDescription>
                </div>
                <Link href={`/trips/${tripId}/expenses`}>
                  <Button variant="outline" size="sm">
                    View Expenses
                  </Button>
                </Link>
              </CardHeader>
              <CardContent className="flex items-baseline justify-between gap-4">
                <span className="text-xs text-slate-500">
                  {data.expenseSummary.expenseCount} active{" "}
                  {data.expenseSummary.expenseCount === 1 ? "expense" : "expenses"}
                </span>
                <span className="font-mono text-xl font-bold text-slate-900 tabular-nums">
                  {formatMinorCurrency(
                    data.expenseSummary.totalMinor,
                    data.expenseSummary.currency
                  )}
                </span>
              </CardContent>
            </Card>
          ) : null}

          {/* Members Snapshot */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <div>
                <CardTitle className="inline-flex items-center gap-2">
                  <Users className="h-4 w-4 text-violet-600" aria-hidden="true" />
                  <span>Members ({data.members.length})</span>
                </CardTitle>
                <CardDescription>Active and departed group participants</CardDescription>
              </div>
              <Link href={`/trips/${tripId}/members`}>
                <Button variant="outline" size="sm">
                  Manage
                </Button>
              </Link>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {data.members.map((member) => (
                <div
                  key={member.userId}
                  className="flex items-center justify-between gap-3 rounded-lg border border-slate-100 bg-slate-50/60 px-3 py-2"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Avatar initials={getInitials(member.fullName)} size="sm" />
                    <span className="truncate text-xs font-medium text-slate-900">
                      {member.fullName}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {member.isOwner ? (
                      <Badge variant="navy" className="gap-1">
                        <Crown className="h-3 w-3 text-blue-400" aria-hidden="true" />
                        <span>Owner</span>
                      </Badge>
                    ) : member.role === "admin" ? (
                      <Badge variant="violet" className="gap-1">
                        <Shield className="h-3 w-3" aria-hidden="true" />
                        <span>Admin</span>
                      </Badge>
                    ) : (
                      <Badge variant="outline">Member</Badge>
                    )}
                    {member.status === "left" ? <Badge variant="secondary">Departed</Badge> : null}
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>

        {/* Right Column: Activity Feed */}
        <Card className="min-w-0 lg:col-span-5">
          <CardHeader>
            <CardTitle>Trip Activity</CardTitle>
            <CardDescription>Trusted server-side audit timeline</CardDescription>
          </CardHeader>
          <CardContent>
            <ActivityFeed entries={data.recentActivity} />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export default function TripOverviewPage({ params }: { params: Promise<{ tripId: string }> }) {
  return (
    <PageTransition>
      <Suspense fallback={<Skeleton className="h-96 w-full rounded-xl" />}>
        <TripOverviewContent paramsPromise={params} />
      </Suspense>
    </PageTransition>
  );
}
