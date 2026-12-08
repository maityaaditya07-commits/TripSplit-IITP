"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Loader2, Pencil, Play, Trash2, X } from "lucide-react";
import {
  deleteTripAction,
  transitionTripStatusAction,
  updateTripAction,
} from "@/app/(dashboard)/trips/actions";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { useToast } from "@/components/shared/toast-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SUPPORTED_CURRENCIES } from "@/lib/constants/trip";
import { ALLOWED_TRIP_TRANSITIONS, updateTripSchema } from "@/lib/validations/trips";
import type { TripShellContext } from "@/services/trips.service";
import type { TripStatus } from "@/types";

const LIFECYCLE_META: Record<
  TripStatus,
  { label: string; description: string; variant: "default" | "violet" | "destructive" }
> = {
  upcoming: {
    label: "Set Upcoming",
    description: "Mark trip as upcoming.",
    variant: "default",
  },
  active: {
    label: "Start Trip",
    description: "Mark this trip as Active while members plan and log expenses.",
    variant: "default",
  },
  completed: {
    label: "Complete Trip",
    description:
      "Close the active trip lifecycle for end-of-trip summary & settlement. All membership and financial history remains preserved.",
    variant: "violet",
  },
  archived: {
    label: "Archive Trip",
    description:
      "Archiving moves this trip to read-only historical storage. Expenses, splits, and membership history remain intact and cannot be edited afterwards.",
    variant: "destructive",
  },
};

export function TripOverviewControls({
  trip,
  canChangeCurrency,
}: {
  trip: TripShellContext;
  canChangeCurrency: boolean;
}) {
  const router = useRouter();
  const { pushToast } = useToast();

  const [editing, setEditing] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [confirmTarget, setConfirmTarget] = React.useState<TripStatus | "delete" | null>(null);
  const [transitionBusy, setTransitionBusy] = React.useState(false);

  const [name, setName] = React.useState(trip.name);
  const [description, setDescription] = React.useState(trip.description);
  const [originName, setOriginName] = React.useState(trip.originName);
  const [destinationName, setDestinationName] = React.useState(trip.destinationName);
  const [startDate, setStartDate] = React.useState(trip.startDate);
  const [endDate, setEndDate] = React.useState(trip.endDate);
  const [baseCurrency, setBaseCurrency] = React.useState(trip.baseCurrency);

  const isAdmin = trip.currentUserRole === "admin" && trip.currentUserStatus === "active";
  if (!isAdmin) return null;

  const allowedNext = ALLOWED_TRIP_TRANSITIONS[trip.status].filter((s) => s !== "archived");
  const isEditable = trip.status !== "archived";

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;

    const parsed = updateTripSchema.safeParse({
      tripId: trip.id,
      name,
      description,
      originName,
      destinationName,
      startDate,
      endDate,
      baseCurrency,
    });

    if (!parsed.success) {
      pushToast("error", parsed.error.issues[0]?.message ?? "Invalid trip details.");
      return;
    }

    setSaving(true);
    try {
      const res = await updateTripAction(parsed.data);
      if (!res.ok) {
        pushToast("error", res.message);
        return;
      }
      pushToast("success", res.message);
      setEditing(false);
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmTransition() {
    if (!confirmTarget || transitionBusy) return;
    setTransitionBusy(true);
    try {
      if (confirmTarget === "delete") {
        const res = await deleteTripAction(trip.id);
        if (!res.ok) {
          pushToast("error", res.message);
          return;
        }
        pushToast("success", res.message);
        setConfirmTarget(null);
        router.push("/trips");
        router.refresh();
        return;
      }

      const res = await transitionTripStatusAction({
        tripId: trip.id,
        nextStatus: confirmTarget,
      });
      if (!res.ok) {
        pushToast("error", res.message);
        return;
      }
      pushToast("success", res.message);
      setConfirmTarget(null);
      router.refresh();
    } finally {
      setTransitionBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {isEditable ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5"
            onClick={() => setEditing((prev) => !prev)}
          >
            {editing ? (
              <>
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Close Editor</span>
              </>
            ) : (
              <>
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Edit Trip</span>
              </>
            )}
          </Button>
        ) : null}

        {allowedNext.map((nextStatus) => {
          const meta = LIFECYCLE_META[nextStatus];
          const Icon = nextStatus === "active" ? Play : CheckCircle2;

          return (
            <Button
              key={nextStatus}
              type="button"
              size="sm"
              variant={meta.variant}
              className="gap-1.5"
              onClick={() => setConfirmTarget(nextStatus)}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{meta.label}</span>
            </Button>
          );
        })}

        {trip.isOwner ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="gap-1.5 text-red-600 hover:bg-red-50 hover:text-red-700"
            onClick={() => setConfirmTarget("delete")}
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Delete Trip</span>
          </Button>
        ) : null}
      </div>

      {editing ? (
        <form
          onSubmit={handleSaveEdit}
          className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5"
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="edit-trip-name" className="text-xs font-medium text-slate-700">
                Trip Name
              </label>
              <Input
                id="edit-trip-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="edit-trip-currency" className="text-xs font-medium text-slate-700">
                Base Currency{" "}
                {!canChangeCurrency ? (
                  <span className="text-amber-700">(Locked — expenses/settlements exist)</span>
                ) : null}
              </label>
              <select
                id="edit-trip-currency"
                value={baseCurrency}
                onChange={(e) => setBaseCurrency(e.target.value)}
                disabled={!canChangeCurrency}
                className="flex h-10 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:opacity-70"
              >
                {SUPPORTED_CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} ({c.symbol})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="edit-trip-origin" className="text-xs font-medium text-slate-700">
                Origin
              </label>
              <Input
                id="edit-trip-origin"
                value={originName}
                onChange={(e) => setOriginName(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="edit-trip-dest" className="text-xs font-medium text-slate-700">
                Primary Destination
              </label>
              <Input
                id="edit-trip-dest"
                value={destinationName}
                onChange={(e) => setDestinationName(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="edit-trip-start" className="text-xs font-medium text-slate-700">
                Start Date
              </label>
              <Input
                id="edit-trip-start"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="edit-trip-end" className="text-xs font-medium text-slate-700">
                End Date
              </label>
              <Input
                id="edit-trip-end"
                type="date"
                value={endDate}
                min={startDate}
                onChange={(e) => setEndDate(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="edit-trip-desc" className="text-xs font-medium text-slate-700">
              Description
            </label>
            <textarea
              id="edit-trip-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={2000}
              className="flex w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
            />
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setEditing(false)}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={saving}>
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : null}
              <span>Save Changes</span>
            </Button>
          </div>
        </form>
      ) : null}

      <ConfirmDialog
        open={confirmTarget !== null}
        title={
          confirmTarget === "delete"
            ? `Delete "${trip.name}"?`
            : confirmTarget
              ? LIFECYCLE_META[confirmTarget].label
              : ""
        }
        description={
          confirmTarget === "delete"
            ? "This permanently deletes the trip along with all stops, expenses, balances, and settlements. This cannot be undone."
            : confirmTarget
              ? LIFECYCLE_META[confirmTarget].description
              : ""
        }
        confirmLabel={
          confirmTarget === "delete"
            ? "Delete Trip"
            : confirmTarget
              ? LIFECYCLE_META[confirmTarget].label
              : "Confirm"
        }
        confirmVariant={confirmTarget === "delete" ? "destructive" : "default"}
        busy={transitionBusy}
        onConfirm={handleConfirmTransition}
        onClose={() => setConfirmTarget(null)}
      />
    </div>
  );
}
