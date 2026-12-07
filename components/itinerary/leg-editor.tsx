"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  Bike,
  Bus,
  Car,
  Check,
  Compass,
  Footprints,
  Loader2,
  Pencil,
  Plane,
  Plus,
  Ship,
  Train,
  X,
} from "lucide-react";
import { updateLegAction } from "@/app/(dashboard)/trips/[tripId]/itinerary/actions";
import { useToast } from "@/components/shared/toast-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { TRANSPORT_MODES } from "@/lib/constants/trip";
import type { ItineraryLegItem } from "@/services/itinerary.service";
import type { TransportMode } from "@/types";

function TransportModeIcon({ mode }: { mode: TransportMode }) {
  const cls = "h-3.5 w-3.5 shrink-0 text-violet-700";
  switch (mode) {
    case "car":
    case "taxi":
      return <Car className={cls} aria-hidden="true" />;
    case "train":
      return <Train className={cls} aria-hidden="true" />;
    case "bus":
      return <Bus className={cls} aria-hidden="true" />;
    case "flight":
      return <Plane className={cls} aria-hidden="true" />;
    case "bike":
      return <Bike className={cls} aria-hidden="true" />;
    case "walking":
      return <Footprints className={cls} aria-hidden="true" />;
    case "ferry":
      return <Ship className={cls} aria-hidden="true" />;
    default:
      return <Compass className={cls} aria-hidden="true" />;
  }
}

function toDateTimeLocalValue(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function LegConnector({
  tripId,
  leg,
  fromName,
  toName,
  canEdit,
  onInsertBetween,
}: {
  tripId: string;
  leg: ItineraryLegItem | undefined;
  fromName: string;
  toName: string;
  canEdit: boolean;
  onInsertBetween: () => void;
}) {
  const router = useRouter();
  const { pushToast } = useToast();

  const [editing, setEditing] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [mode, setMode] = React.useState<TransportMode>(leg?.transportMode ?? "car");
  const [departureAt, setDepartureAt] = React.useState(
    toDateTimeLocalValue(leg?.departureAt ?? null)
  );
  const [arrivalAt, setArrivalAt] = React.useState(toDateTimeLocalValue(leg?.arrivalAt ?? null));
  const [notes, setNotes] = React.useState(leg?.notes ?? "");

  const modeLabel =
    TRANSPORT_MODES.find((m) => m.value === (leg?.transportMode ?? "car"))?.label ?? "Car";

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!leg || saving) return;

    setSaving(true);
    try {
      const res = await updateLegAction({
        tripId,
        legId: leg.id,
        transportMode: mode,
        departureAt: departureAt ? new Date(departureAt).toISOString() : null,
        arrivalAt: arrivalAt ? new Date(arrivalAt).toISOString() : null,
        notes,
      });
      pushToast(res.ok ? "success" : "error", res.message);
      if (res.ok) {
        setEditing(false);
        router.refresh();
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="relative ml-4 border-l-2 border-dashed border-slate-300 py-2.5 pl-4 sm:ml-6 sm:pl-6">
      <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 px-3 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2 text-xs">
            <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-violet-100">
              <TransportModeIcon mode={leg?.transportMode ?? "car"} />
            </span>
            <div className="min-w-0">
              <p className="truncate font-semibold text-slate-800">
                {modeLabel}:{" "}
                <span className="font-normal text-slate-600">
                  {fromName} → {toName}
                </span>
              </p>
              {leg?.notes ? (
                <p className="truncate text-[11px] text-slate-500">{leg.notes}</p>
              ) : null}
            </div>
          </div>

          {canEdit ? (
            <div className="flex shrink-0 items-center gap-1.5">
              {leg ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 gap-1 px-2 text-[11px]"
                  onClick={() => {
                    if (!editing) {
                      setMode(leg.transportMode);
                      setDepartureAt(toDateTimeLocalValue(leg.departureAt));
                      setArrivalAt(toDateTimeLocalValue(leg.arrivalAt));
                      setNotes(leg.notes);
                    }
                    setEditing((prev) => !prev);
                  }}
                >
                  {editing ? (
                    <>
                      <X className="h-3 w-3" aria-hidden="true" />
                      <span>Close</span>
                    </>
                  ) : (
                    <>
                      <Pencil className="h-3 w-3" aria-hidden="true" />
                      <span>Mode</span>
                    </>
                  )}
                </Button>
              ) : null}

              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 gap-1 bg-white px-2 text-[11px]"
                onClick={onInsertBetween}
              >
                <Plus className="h-3 w-3 text-blue-600" aria-hidden="true" />
                <span>Insert Stop</span>
              </Button>
            </div>
          ) : null}
        </div>

        {editing && leg ? (
          <form
            onSubmit={handleSave}
            className="mt-3 space-y-2.5 border-t border-slate-200/80 pt-3"
          >
            <div className="grid gap-2.5 sm:grid-cols-3">
              <div className="space-y-1">
                <label
                  htmlFor={`leg-mode-${leg.id}`}
                  className="text-[11px] font-medium text-slate-700"
                >
                  Travel Mode
                </label>
                <select
                  id={`leg-mode-${leg.id}`}
                  value={mode}
                  onChange={(e) => setMode(e.target.value as TransportMode)}
                  disabled={saving}
                  className="flex h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-800"
                >
                  {TRANSPORT_MODES.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor={`leg-dep-${leg.id}`}
                  className="text-[11px] font-medium text-slate-700"
                >
                  Departure (Optional)
                </label>
                <Input
                  id={`leg-dep-${leg.id}`}
                  type="datetime-local"
                  value={departureAt}
                  onChange={(e) => setDepartureAt(e.target.value)}
                  disabled={saving}
                  className="h-9 text-xs"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor={`leg-arr-${leg.id}`}
                  className="text-[11px] font-medium text-slate-700"
                >
                  Arrival (Optional)
                </label>
                <Input
                  id={`leg-arr-${leg.id}`}
                  type="datetime-local"
                  value={arrivalAt}
                  onChange={(e) => setArrivalAt(e.target.value)}
                  disabled={saving}
                  className="h-9 text-xs"
                />
              </div>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <Input
                placeholder="Leg notes (train number, airline, pickup spot...)"
                aria-label="Leg notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                disabled={saving}
                maxLength={1000}
                className="h-9 flex-1 text-xs"
              />
              <Button type="submit" size="sm" disabled={saving} className="shrink-0 gap-1">
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>Save Leg</span>
              </Button>
            </div>
          </form>
        ) : null}
      </div>
    </div>
  );
}
