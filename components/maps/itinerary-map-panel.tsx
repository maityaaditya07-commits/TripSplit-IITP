"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { AlertTriangle, Info, MapPin } from "lucide-react";
import type { MappedStop } from "@/components/maps/itinerary-leaflet-map";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import type { ItineraryStopItem } from "@/services/itinerary.service";

const DynamicLeafletMap = dynamic(() => import("@/components/maps/itinerary-leaflet-map"), {
  ssr: false,
  loading: () => <Skeleton className="h-[320px] w-full rounded-xl sm:h-[380px] lg:h-[460px]" />,
});

class MapErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="flex h-[280px] flex-col items-center justify-center rounded-xl border border-amber-200 bg-amber-50/60 p-6 text-center"
        >
          <AlertTriangle className="mb-2 h-6 w-6 text-amber-600" aria-hidden="true" />
          <p className="text-sm font-semibold text-slate-900">Map failed to initialize</p>
          <p className="mt-1 max-w-xs text-xs text-slate-600">
            Your itinerary timeline remains fully usable. Try refreshing if browser map rendering
            failed.
          </p>
        </div>
      );
    }
    return this.props.children;
  }
}

export function ItineraryMapPanel({
  stops,
  selectedStopId,
  onSelectStop,
}: {
  stops: ReadonlyArray<ItineraryStopItem>;
  selectedStopId: string | null;
  onSelectStop: (stopId: string) => void;
}) {
  const mappedStops = React.useMemo<MappedStop[]>(
    () =>
      stops.filter(
        (s): s is MappedStop =>
          typeof s.latitude === "number" &&
          Number.isFinite(s.latitude) &&
          typeof s.longitude === "number" &&
          Number.isFinite(s.longitude)
      ),
    [stops]
  );

  const unmappedCount = stops.length - mappedStops.length;

  return (
    <Card className="overflow-hidden">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle>Route Map</CardTitle>
            <CardDescription>
              {mappedStops.length} of {stops.length} {stops.length === 1 ? "stop" : "stops"} pinned
              on OpenStreetMap
            </CardDescription>
          </div>
          {mappedStops.length >= 2 ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-[11px] font-medium text-blue-800">
              <Info className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>Schematic lines (not road route)</span>
            </span>
          ) : null}
        </div>
      </CardHeader>

      <CardContent className="space-y-3">
        {mappedStops.length === 0 ? (
          <div className="flex h-[260px] flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-white/60 p-6 text-center">
            <MapPin className="mb-2 h-6 w-6 text-blue-600" aria-hidden="true" />
            <p className="text-sm font-medium text-slate-900">No mapped coordinates yet</p>
            <p className="mt-1 max-w-xs text-xs leading-relaxed text-slate-500">
              Use Place Lookup or enter latitude & longitude when adding or editing a stop to see it
              pinned on the map.
            </p>
          </div>
        ) : (
          <MapErrorBoundary>
            <DynamicLeafletMap
              stops={mappedStops}
              selectedStopId={selectedStopId}
              onSelectStop={onSelectStop}
            />
          </MapErrorBoundary>
        )}

        {unmappedCount > 0 && mappedStops.length > 0 ? (
          <p className="text-[11px] text-slate-500">
            {unmappedCount} {unmappedCount === 1 ? "stop has" : "stops have"} no coordinates yet and{" "}
            {unmappedCount === 1 ? "is" : "are"} shown in the timeline only.
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
