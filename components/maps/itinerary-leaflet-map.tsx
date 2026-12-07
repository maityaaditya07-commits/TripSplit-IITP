"use client";

import * as React from "react";
import L from "leaflet";
import { MapContainer, Marker, Polyline, Popup, TileLayer, useMap } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import type { ItineraryStopItem } from "@/services/itinerary.service";

export interface MappedStop extends ItineraryStopItem {
  latitude: number;
  longitude: number;
}

function createNumberedMarkerIcon(orderNumber: number, selected: boolean): L.DivIcon {
  const bg = selected ? "#007AFF" : "#09090B";
  const ring = selected ? "0 0 0 4px rgba(0, 122, 255, 0.28)" : "0 2px 6px rgba(9, 9, 11, 0.35)";

  return L.divIcon({
    className: "tripsplit-numbered-marker",
    html: `<div style="display:flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:9999px;background:${bg};color:#ffffff;font-weight:700;font-size:12px;border:2px solid #ffffff;box-shadow:${ring};font-family:ui-monospace,monospace;">${orderNumber}</div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    popupAnchor: [0, -14],
  });
}

function MapViewportController({
  stops,
  selectedStopId,
}: {
  stops: ReadonlyArray<MappedStop>;
  selectedStopId: string | null;
}) {
  const map = useMap();
  const boundsKey = stops.map((s) => `${s.id}:${s.latitude}:${s.longitude}`).join("|");

  React.useEffect(() => {
    if (stops.length === 0) return;
    if (stops.length === 1 && stops[0]) {
      map.setView([stops[0].latitude, stops[0].longitude], 11, { animate: true });
      return;
    }
    const bounds = L.latLngBounds(stops.map((s) => [s.latitude, s.longitude] as [number, number]));
    map.fitBounds(bounds, { padding: [36, 36], maxZoom: 13, animate: true });
  }, [boundsKey, map, stops]);

  React.useEffect(() => {
    if (!selectedStopId) return;
    const target = stops.find((s) => s.id === selectedStopId);
    if (!target) return;
    map.panTo([target.latitude, target.longitude], { animate: true });
  }, [selectedStopId, stops, map]);

  return null;
}

export default function ItineraryLeafletMap({
  stops,
  selectedStopId,
  onSelectStop,
}: {
  stops: ReadonlyArray<MappedStop>;
  selectedStopId: string | null;
  onSelectStop: (stopId: string) => void;
}) {
  const [tileError, setTileError] = React.useState(false);

  const initialCenter: [number, number] =
    stops[0] !== undefined ? [stops[0].latitude, stops[0].longitude] : [26.9124, 75.7873];

  const schematicPath: Array<[number, number]> = stops.map((s) => [s.latitude, s.longitude]);

  return (
    <div className="relative h-[320px] w-full overflow-hidden rounded-xl border border-slate-200 sm:h-[380px] lg:h-[460px]">
      <MapContainer
        center={initialCenter}
        zoom={6}
        scrollWheelZoom={false}
        className="z-0 h-full w-full"
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          eventHandlers={{
            tileerror: () => setTileError(true),
          }}
        />

        <MapViewportController stops={stops} selectedStopId={selectedStopId} />

        {schematicPath.length >= 2 ? (
          <Polyline
            positions={schematicPath}
            pathOptions={{
              color: "#007AFF",
              weight: 3,
              opacity: 0.82,
              dashArray: "7 7",
            }}
          />
        ) : null}

        {stops.map((stop) => (
          <Marker
            key={stop.id}
            position={[stop.latitude, stop.longitude]}
            icon={createNumberedMarkerIcon(stop.sequenceOrder + 1, stop.id === selectedStopId)}
            eventHandlers={{
              click: () => onSelectStop(stop.id),
            }}
          >
            <Popup>
              <div className="min-w-[140px] space-y-1 text-xs">
                <p className="font-semibold text-slate-900">
                  #{stop.sequenceOrder + 1} · {stop.name}
                </p>
                {stop.address ? <p className="text-slate-600">{stop.address}</p> : null}
                <p className="font-mono text-[10px] text-slate-500">
                  {stop.latitude.toFixed(4)}, {stop.longitude.toFixed(4)}
                </p>
              </div>
            </Popup>
          </Marker>
        ))}
      </MapContainer>

      {tileError ? (
        <div
          role="status"
          className="absolute right-3 bottom-9 left-3 z-[400] rounded-lg border border-amber-200 bg-amber-50/95 px-3 py-1.5 text-[11px] text-amber-900 shadow-xs"
        >
          OpenStreetMap tiles could not load cleanly (network or rate limit). Stop markers and
          itinerary remain active.
        </div>
      ) : null}
    </div>
  );
}
