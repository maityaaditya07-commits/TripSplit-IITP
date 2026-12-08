"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Trash2 } from "lucide-react";
import { deleteTripAction, transitionTripStatusAction } from "@/app/(dashboard)/trips/actions";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { useToast } from "@/components/shared/toast-provider";
import { Button } from "@/components/ui/button";
import { ALLOWED_TRIP_TRANSITIONS } from "@/lib/validations/trips";
import type { MemberRole, TripStatus } from "@/types";

export function TripCardActions({
  tripId,
  tripName,
  status,
  myRole,
  isOwner,
}: {
  tripId: string;
  tripName: string;
  status: TripStatus;
  myRole: MemberRole;
  isOwner: boolean;
}) {
  const router = useRouter();
  const { pushToast } = useToast();
  const [confirmTarget, setConfirmTarget] = React.useState<"completed" | "delete" | null>(null);
  const [busy, setBusy] = React.useState(false);

  if (myRole !== "admin" && !isOwner) return null;

  const allowed = ALLOWED_TRIP_TRANSITIONS[status];
  const canComplete = myRole === "admin" && allowed.includes("completed");
  const canDelete = isOwner;

  if (!canComplete && !canDelete) return null;

  async function handleConfirm() {
    if (!confirmTarget || busy) return;
    setBusy(true);
    try {
      const res =
        confirmTarget === "delete"
          ? await deleteTripAction(tripId)
          : await transitionTripStatusAction({
              tripId,
              nextStatus: "completed",
            });
      pushToast(res.ok ? "success" : "error", res.message);
      if (res.ok) {
        setConfirmTarget(null);
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="flex items-center gap-1">
        {canComplete ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            title="Mark Trip Completed"
            aria-label={`Complete trip ${tripName}`}
            onClick={() => setConfirmTarget("completed")}
            className="h-8 w-8 p-0 text-slate-500 hover:bg-emerald-50 hover:text-emerald-700"
          >
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
          </Button>
        ) : null}
        {canDelete ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            title="Delete Trip"
            aria-label={`Delete trip ${tripName}`}
            onClick={() => setConfirmTarget("delete")}
            className="h-8 w-8 p-0 text-slate-500 hover:bg-red-50 hover:text-red-600"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          </Button>
        ) : null}
      </div>

      <ConfirmDialog
        open={Boolean(confirmTarget)}
        title={
          confirmTarget === "completed" ? `Mark "${tripName}" completed?` : `Delete "${tripName}"?`
        }
        description={
          confirmTarget === "completed"
            ? "Completed trips stay accessible for viewing balances, settlements, and analytics."
            : "This permanently deletes the trip along with all stops, expenses, balances, and settlements. This cannot be undone."
        }
        confirmLabel={confirmTarget === "completed" ? "Mark Completed" : "Delete Trip"}
        confirmVariant={confirmTarget === "delete" ? "destructive" : "default"}
        busy={busy}
        onClose={() => setConfirmTarget(null)}
        onConfirm={handleConfirm}
      />
    </>
  );
}
