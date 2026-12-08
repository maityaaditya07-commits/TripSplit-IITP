import Link from "next/link";
import { ArrowRight, Calendar, Crown, MapPin, Shield, Users } from "lucide-react";
import { InteractiveCard } from "@/components/motion/primitives";
import { TripCardActions } from "@/components/trips/trip-card-actions";
import { TripStatusBadge } from "@/components/trips/trip-status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import type { TripSummaryCard } from "@/services/trips.service";

function formatShortDate(isoDate: string): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

export function TripCard({ trip }: { trip: TripSummaryCard }) {
  return (
    <InteractiveCard className="h-full rounded-xl">
      <Card className="flex h-full flex-col justify-between">
        <div>
          <CardHeader className="space-y-3 pb-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <TripStatusBadge status={trip.status} />
              <div className="flex items-center gap-1.5">
                <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-medium text-slate-700">
                  {trip.baseCurrency}
                </span>
                {trip.isOwner ? (
                  <Badge variant="navy" className="gap-1">
                    <Crown className="h-3 w-3 text-blue-400" aria-hidden="true" />
                    <span>Owner</span>
                  </Badge>
                ) : trip.myRole === "admin" ? (
                  <Badge variant="violet" className="gap-1">
                    <Shield className="h-3 w-3" aria-hidden="true" />
                    <span>Admin</span>
                  </Badge>
                ) : (
                  <Badge variant="outline">Member</Badge>
                )}
              </div>
            </div>

            <div className="space-y-1">
              <CardTitle className="line-clamp-1 text-base sm:text-lg">
                <Link
                  href={`/trips/${trip.id}/overview`}
                  className="transition-colors hover:text-blue-600"
                >
                  {trip.name}
                </Link>
              </CardTitle>
              <p className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
                <MapPin className="h-3.5 w-3.5 shrink-0 text-blue-600" aria-hidden="true" />
                <span className="truncate">
                  {trip.originName} → {trip.destinationName}
                </span>
              </p>
            </div>
          </CardHeader>

          <CardContent className="space-y-3 pb-4">
            {trip.description ? (
              <p className="line-clamp-2 text-xs leading-relaxed text-slate-500">
                {trip.description}
              </p>
            ) : null}

            <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 text-xs">
              <div className="min-w-0">
                <span className="block text-[10px] font-medium text-slate-400 uppercase">
                  Dates
                </span>
                <span className="inline-flex items-center gap-1 truncate font-medium text-slate-700">
                  <Calendar className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
                  <span className="truncate">
                    {formatShortDate(trip.startDate)} – {formatShortDate(trip.endDate)}
                  </span>
                </span>
              </div>
              <div className="min-w-0">
                <span className="block text-[10px] font-medium text-slate-400 uppercase">
                  Group
                </span>
                <span className="inline-flex items-center gap-1 truncate font-medium text-slate-700">
                  <Users className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
                  <span>
                    {trip.activeMemberCount} {trip.activeMemberCount === 1 ? "member" : "members"}
                  </span>
                </span>
              </div>
            </div>

            <p className="truncate text-[11px] text-slate-500">
              Created by <span className="font-medium text-slate-700">{trip.ownerName}</span>
            </p>
          </CardContent>
        </div>

        <CardFooter className="flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
          <div className="flex items-center gap-2">
            <Link
              href={`/trips/${trip.id}/members`}
              className="text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              Manage Members
            </Link>
            <TripCardActions
              tripId={trip.id}
              tripName={trip.name}
              status={trip.status}
              myRole={trip.myRole}
              isOwner={trip.isOwner}
            />
          </div>
          <Link href={`/trips/${trip.id}/overview`}>
            <Button size="sm" variant="outline" className="gap-1.5">
              <span>Open</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </Link>
        </CardFooter>
      </Card>
    </InteractiveCard>
  );
}
