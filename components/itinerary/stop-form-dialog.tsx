"use client";

import * as React from "react";
import { AlertCircle, ChevronDown, ChevronUp, Loader2, MapPin, Search, X } from "lucide-react";
import {
  insertStopAction,
  searchPlacesAction,
  updateStopAction,
} from "@/app/(dashboard)/trips/[tripId]/itinerary/actions";
import { DialogMotion } from "@/components/motion/primitives";
import { useToast } from "@/components/shared/toast-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { GeocodingCandidate } from "@/services/geocoding.provider";
import type { ItineraryStopItem } from "@/services/itinerary.service";

function toDateTimeLocalValue(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function StopFormDialog({
  open,
  tripId,
  itineraryVersion,
  tripStartDate,
  tripEndDate,
  editingStop,
  insertAfterStopId,
  insertAtStart,
  onSuccess,
  onClose,
}: {
  open: boolean;
  tripId: string;
  itineraryVersion: number;
  tripStartDate: string;
  tripEndDate: string;
  editingStop: ItineraryStopItem | null;
  insertAfterStopId: string | null;
  insertAtStart?: boolean;
  onSuccess: () => void;
  onClose: () => void;
}) {
  const { pushToast } = useToast();

  const [name, setName] = React.useState(editingStop?.name ?? "");
  const [address, setAddress] = React.useState(editingStop?.address ?? "");
  const [latitude, setLatitude] = React.useState(
    editingStop?.latitude !== null && editingStop?.latitude !== undefined
      ? String(editingStop.latitude)
      : ""
  );
  const [longitude, setLongitude] = React.useState(
    editingStop?.longitude !== null && editingStop?.longitude !== undefined
      ? String(editingStop.longitude)
      : ""
  );
  const [arrivalAt, setArrivalAt] = React.useState(
    toDateTimeLocalValue(editingStop?.arrivalAt ?? null)
  );
  const [departureAt, setDepartureAt] = React.useState(
    toDateTimeLocalValue(editingStop?.departureAt ?? null)
  );
  const [stayDuration, setStayDuration] = React.useState(
    editingStop?.stayDurationMinutes !== null && editingStop?.stayDurationMinutes !== undefined
      ? String(editingStop.stayDurationMinutes)
      : ""
  );
  const [notes, setNotes] = React.useState(editingStop?.notes ?? "");

  const [searching, setSearching] = React.useState(false);
  const [candidates, setCandidates] = React.useState<GeocodingCandidate[]>([]);
  const [lookupMessage, setLookupMessage] = React.useState<string | null>(null);
  const [showAdvanced, setShowAdvanced] = React.useState(false);

  const [submitting, setSubmitting] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  React.useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !submitting) {
        onClose();
      }
    }
    if (open) {
      document.addEventListener("keydown", onKeyDown);
      document.body.style.overflow = "hidden";
    }
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = "";
    };
  }, [open, submitting, onClose]);

  if (!open) return null;

  async function handlePlaceLookup() {
    if (searching) return;
    const query = address.trim() || name.trim();
    if (query.length < 2) {
      setLookupMessage("Enter a stop name or location first to pin it on the map.");
      return;
    }
    setSearching(true);
    setLookupMessage(null);
    setCandidates([]);
    try {
      const res = await searchPlacesAction(tripId, query);
      if (!res.ok) {
        setLookupMessage(res.message);
        return;
      }
      const found = res.data?.candidates ?? [];
      setCandidates(found);
      if (found.length === 0) {
        setLookupMessage(
          "No matching places found. You can still save the stop without coordinates."
        );
      }
    } finally {
      setSearching(false);
    }
  }

  function applyCandidate(candidate: GeocodingCandidate) {
    if (!name.trim()) {
      setName(candidate.displayName.split(",")[0]?.trim() ?? candidate.displayName);
    }
    setAddress(candidate.displayName.slice(0, 300));
    setLatitude(String(candidate.latitude));
    setLongitude(String(candidate.longitude));
    setCandidates([]);
    setLookupMessage("Pinned on map.");
  }

  function clearCoordinates() {
    setLatitude("");
    setLongitude("");
    setLookupMessage(null);
  }

  const hasCoordinates = Boolean(latitude.trim() && longitude.trim());

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setErrorMsg(null);

    const parsedLat = latitude.trim() ? Number(latitude.trim()) : null;
    const parsedLng = longitude.trim() ? Number(longitude.trim()) : null;
    const parsedStay = stayDuration.trim() ? Number(stayDuration.trim()) : null;

    if (
      (parsedLat !== null && !Number.isFinite(parsedLat)) ||
      (parsedLng !== null && !Number.isFinite(parsedLng))
    ) {
      setErrorMsg("Latitude and longitude must be valid numbers.");
      return;
    }

    if (parsedStay !== null && (!Number.isInteger(parsedStay) || parsedStay < 0)) {
      setErrorMsg("Stay duration must be a whole number of minutes (0 or more).");
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        tripId,
        name,
        address: address.trim() || null,
        latitude: parsedLat,
        longitude: parsedLng,
        arrivalAt: arrivalAt ? new Date(arrivalAt).toISOString() : null,
        departureAt: departureAt ? new Date(departureAt).toISOString() : null,
        stayDurationMinutes: parsedStay,
        notes,
      };

      const res = editingStop
        ? await updateStopAction({ ...payload, stopId: editingStop.id })
        : await insertStopAction({
            ...payload,
            insertAfterStopId,
            insertAtStart: Boolean(insertAtStart),
            expectedVersion: itineraryVersion,
          });

      if (!res.ok) {
        setErrorMsg(res.message);
        pushToast("error", res.message);
        return;
      }

      pushToast("success", res.message);
      onSuccess();
      onClose();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="stop-dialog-title"
    >
      <div
        className="fixed inset-0 bg-slate-950/55 backdrop-blur-[1px]"
        onClick={() => {
          if (!submitting) onClose();
        }}
      />
      <DialogMotion
        open={open}
        className="relative z-10 max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-slate-200 bg-white p-5 shadow-xl sm:p-6"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2
              id="stop-dialog-title"
              className="text-base font-semibold text-slate-900 sm:text-lg"
            >
              {editingStop
                ? `Edit Stop: ${editingStop.name}`
                : insertAfterStopId
                  ? "Insert Stop Into Route"
                  : insertAtStart
                    ? "Insert Starting Stop"
                    : "Add Itinerary Stop"}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Trip dates: {tripStartDate} to {tripEndDate}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close stop form"
            disabled={submitting}
            onClick={onClose}
            className="cursor-pointer rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {errorMsg ? (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-900"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
        ) : null}

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
          <div className="space-y-1">
            <label htmlFor="stop-name" className="text-xs font-medium text-slate-800">
              Stop Name <span className="text-red-500">*</span>
            </label>
            <Input
              id="stop-name"
              placeholder="e.g. Jaipur"
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={submitting}
              maxLength={160}
              required
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="stop-address" className="text-xs font-medium text-slate-800">
                Location (Optional)
              </label>
              {hasCoordinates ? (
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-700">
                  <MapPin className="h-3 w-3" aria-hidden="true" />
                  Pinned on map
                  <button
                    type="button"
                    onClick={clearCoordinates}
                    disabled={submitting}
                    className="cursor-pointer text-slate-400 underline hover:text-slate-700"
                  >
                    Clear
                  </button>
                </span>
              ) : null}
            </div>
            <div className="flex gap-2">
              <Input
                id="stop-address"
                placeholder="e.g. Pink City, Jaipur"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                disabled={submitting}
                maxLength={300}
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={searching || submitting}
                onClick={handlePlaceLookup}
                className="shrink-0 gap-1"
                title="Find and pin this stop on the map"
              >
                {searching ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Search className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>Pin on map</span>
              </Button>
            </div>

            {lookupMessage && !hasCoordinates ? (
              <p className="text-[11px] text-slate-600">{lookupMessage}</p>
            ) : null}

            {candidates.length > 0 ? (
              <ul className="max-h-36 space-y-1 overflow-y-auto pt-1">
                {candidates.map((cand) => (
                  <li key={`${cand.latitude}-${cand.longitude}-${cand.displayName}`}>
                    <button
                      type="button"
                      onClick={() => applyCandidate(cand)}
                      className="flex w-full cursor-pointer items-start gap-2 rounded-xl border border-slate-200 bg-slate-50/80 px-2.5 py-2 text-left text-xs hover:border-blue-300 hover:bg-blue-50/50"
                    >
                      <MapPin
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-600"
                        aria-hidden="true"
                      />
                      <span className="min-w-0 flex-1 truncate font-medium text-slate-900">
                        {cand.displayName}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label htmlFor="stop-arrival" className="text-xs font-medium text-slate-800">
                Planned Arrival
              </label>
              <Input
                id="stop-arrival"
                type="datetime-local"
                value={arrivalAt}
                onChange={(e) => setArrivalAt(e.target.value)}
                disabled={submitting}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="stop-departure" className="text-xs font-medium text-slate-800">
                Planned Departure
              </label>
              <Input
                id="stop-departure"
                type="datetime-local"
                value={departureAt}
                onChange={(e) => setDepartureAt(e.target.value)}
                disabled={submitting}
              />
            </div>
          </div>

          <div className="space-y-1">
            <label htmlFor="stop-notes" className="text-xs font-medium text-slate-800">
              Notes
            </label>
            <textarea
              id="stop-notes"
              rows={2}
              placeholder="Hotel check-in details, landmarks, or meeting point..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              disabled={submitting}
              maxLength={2000}
              className="flex w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400"
            />
          </div>

          <div className="rounded-lg border border-slate-200/80 bg-slate-50/50 px-3 py-2">
            <button
              type="button"
              onClick={() => setShowAdvanced((prev) => !prev)}
              aria-expanded={showAdvanced}
              className="flex w-full cursor-pointer items-center justify-between text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              <span>Advanced options (coordinates &amp; stay duration)</span>
              {showAdvanced ? (
                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>

            {showAdvanced ? (
              <div className="mt-3 space-y-3 border-t border-slate-200/70 pt-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <label htmlFor="stop-lat" className="text-xs font-medium text-slate-800">
                      Latitude (-90 to 90)
                    </label>
                    <Input
                      id="stop-lat"
                      type="number"
                      step="any"
                      placeholder="26.9124"
                      value={latitude}
                      onChange={(e) => setLatitude(e.target.value)}
                      disabled={submitting}
                      className="bg-white font-mono text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="stop-lng" className="text-xs font-medium text-slate-800">
                      Longitude (-180 to 180)
                    </label>
                    <Input
                      id="stop-lng"
                      type="number"
                      step="any"
                      placeholder="75.7873"
                      value={longitude}
                      onChange={(e) => setLongitude(e.target.value)}
                      disabled={submitting}
                      className="bg-white font-mono text-xs"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label htmlFor="stop-stay" className="text-xs font-medium text-slate-800">
                    Stay Duration (Minutes, Optional)
                  </label>
                  <Input
                    id="stop-stay"
                    type="number"
                    min={0}
                    placeholder="e.g. 1440 for 1 day"
                    value={stayDuration}
                    onChange={(e) => setStayDuration(e.target.value)}
                    disabled={submitting}
                    className="bg-white font-mono text-xs"
                  />
                </div>
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={submitting}
              onClick={onClose}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={submitting}>
              {submitting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : null}
              <span>{editingStop ? "Save Stop" : "Add Stop"}</span>
            </Button>
          </div>
        </form>
      </DialogMotion>
    </div>
  );
}
