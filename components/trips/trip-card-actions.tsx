"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Archive, CheckCircle2 } from "lucide-react";
import { transitionTripStatusAction } from "@/app/(dashboard)/trips/actions";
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
}: {
  tripId: string;
  tripName: string;
  status: TripStatus;
  myRole: MemberRole;
}) {
  const router = useRouter();
  const { pushToast } = useToast();
  const [confirmTarget, setConfirmTarget] = React.useState<"completed" | "archived" | null>(null);
  const [busy, setBusy] = React.useState(false);

  if (myRole !== "admin") return null;

  const allowed = ALLOWED_TRIP_TRANSITIONS[status];
  const canComplete = allowed.includes("completed");
  const canArchive = allowed.includes("archived");

  if (!canComplete && !canArchive) return null;

  async function handleConfirm() {
    if (!confirmTarget || busy) return;
    setBusy(true);
    try {
      const res = await transitionTripStatusAction({
        tripId,
        nextStatus: confirmTarget,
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
        {canArchive ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            title="Archive / Cancel Trip"
            aria-label={`Archive trip ${tripName}`}
            onClick={() => setConfirmTarget("archived")}
            className="h-8 w-8 p-0 text-slate-500 hover:bg-red-50 hover:text-red-600"
          >
            <Archive className="h-4 w-4" aria-hidden="true" />
          </Button>
        ) : null}
      </div>

      <ConfirmDialog
        open={Boolean(confirmTarget)}
        title={
          confirmTarget === "completed" ? `Mark "${tripName}" completed?` : `Archive "${tripName}"?`
        }
        description={
          confirmTarget === "completed"
            ? "Completed trips stay accessible for viewing balances, settlements, and analytics."
            : "Archiving locks the trip as read-only while preserving all expenses, balances, and audit logs."
        }
        confirmLabel={confirmTarget === "completed" ? "Mark Completed" : "Archive Trip"}
        confirmVariant={confirmTarget === "archived" ? "destructive" : "default"}
        busy={busy}
        onClose={() => setConfirmTarget(null)}
        onConfirm={handleConfirm}
      />
    </>
  );
}
