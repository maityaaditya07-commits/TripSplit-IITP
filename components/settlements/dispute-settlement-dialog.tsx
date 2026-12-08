"use client";

import * as React from "react";
import { Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatMinorCurrency } from "@/lib/utils";
import type { SettlementRecordItem } from "@/services/settlements.service";

export function DisputeSettlementDialog({
  target,
  busy,
  error,
  onSubmit,
  onClose,
}: {
  target: SettlementRecordItem | null;
  busy: boolean;
  error: string | null;
  onSubmit: (reason: string) => Promise<void> | void;
  onClose: () => void;
}) {
  const [reason, setReason] = React.useState("");

  React.useEffect(() => {
    if (!target) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy) {
        onClose();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [target, busy, onClose]);

  if (!target) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="dispute-dialog-title"
    >
      <div
        className="fixed inset-0 bg-slate-950/55 backdrop-blur-[1px]"
        onClick={() => {
          if (!busy) onClose();
        }}
      />
      <div className="relative z-10 w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl sm:p-6">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 id="dispute-dialog-title" className="text-base font-semibold text-zinc-950">
              Dispute Settlement Claim
            </h3>
            <p className="mt-1 text-xs text-slate-600">
              Flagging{" "}
              <span className="font-mono font-semibold">
                {formatMinorCurrency(target.amountMinor, target.currency)}
              </span>{" "}
              claimed by {target.fromUserName} preserves the record in audit history without
              altering balances.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close dispute dialog"
            disabled={busy}
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void onSubmit(reason);
          }}
          className="mt-4 space-y-3"
        >
          <div>
            <label
              htmlFor="dispute-reason-input"
              className="mb-1.5 block text-xs font-semibold text-slate-700"
            >
              Dispute Reason (required)
            </label>
            <textarea
              id="dispute-reason-input"
              autoFocus
              rows={3}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g., Transfer was never received in my bank account or wrong amount."
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-zinc-950 focus:ring-2 focus:ring-blue-500/30 focus:outline-none"
              required
            />
          </div>

          {error ? (
            <p role="alert" className="text-xs font-medium text-red-600">
              {error}
            </p>
          ) : null}

          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onClose}>
              Keep Pending
            </Button>
            <Button
              type="submit"
              variant="destructive"
              size="sm"
              disabled={busy}
              className="gap-1.5"
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              <span>Submit Dispute</span>
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
