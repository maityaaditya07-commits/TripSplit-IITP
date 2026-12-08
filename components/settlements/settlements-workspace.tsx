"use client";

import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Clock, Filter, History, Info } from "lucide-react";
import {
  cancelSettlementAction,
  confirmSettlementAction,
  disputeSettlementAction,
} from "@/app/(dashboard)/trips/[tripId]/settlements/actions";
import { DisputeSettlementDialog } from "@/components/settlements/dispute-settlement-dialog";
import { SettlementBalancesSummary } from "@/components/settlements/settlement-balances-summary";
import { SettlementRecordCard } from "@/components/settlements/settlement-record-card";
import { SettlementRepaymentGrid } from "@/components/settlements/settlement-repayment-grid";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { EmptyState } from "@/components/shared/empty-state";
import { useToast } from "@/components/shared/toast-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatMinorCurrency } from "@/lib/utils";
import type {
  SettlementRecordItem,
  TripSettlementsWorkspaceData,
} from "@/services/settlements.service";

export function SettlementsWorkspace({ data }: { data: TripSettlementsWorkspaceData }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { pushToast } = useToast();

  const [expandedIds, setExpandedIds] = React.useState<Record<string, boolean>>({});
  const [confirmTarget, setConfirmTarget] = React.useState<SettlementRecordItem | null>(null);
  const [cancelTarget, setCancelTarget] = React.useState<SettlementRecordItem | null>(null);
  const [disputeTarget, setDisputeTarget] = React.useState<SettlementRecordItem | null>(null);
  const [disputeError, setDisputeError] = React.useState<string | null>(null);
  const [actionBusy, setActionBusy] = React.useState(false);

  async function handleConfirmReceipt() {
    if (!confirmTarget || actionBusy) return;
    setActionBusy(true);
    try {
      const res = await confirmSettlementAction({
        tripId: data.tripId,
        settlementId: confirmTarget.id,
        expectedVersion: confirmTarget.version,
      });
      pushToast(res.ok ? "success" : "error", res.message);
      if (res.ok) {
        setConfirmTarget(null);
        router.refresh();
      }
    } finally {
      setActionBusy(false);
    }
  }

  async function handleCancelSettlement() {
    if (!cancelTarget || actionBusy) return;
    setActionBusy(true);
    try {
      const res = await cancelSettlementAction({
        tripId: data.tripId,
        settlementId: cancelTarget.id,
        expectedVersion: cancelTarget.version,
      });
      pushToast(res.ok ? "success" : "error", res.message);
      if (res.ok) {
        setCancelTarget(null);
        router.refresh();
      }
    } finally {
      setActionBusy(false);
    }
  }

  async function handleSubmitDispute(rawReason: string) {
    if (!disputeTarget || actionBusy) return;
    const clean = rawReason.trim();
    if (clean.length < 3 || clean.length > 500) {
      setDisputeError("Enter a clear reason between 3 and 500 characters.");
      return;
    }

    setActionBusy(true);
    setDisputeError(null);
    try {
      const res = await disputeSettlementAction({
        tripId: data.tripId,
        settlementId: disputeTarget.id,
        reason: clean,
        expectedVersion: disputeTarget.version,
      });
      if (!res.ok) {
        setDisputeError(res.message);
        pushToast("error", res.message);
        return;
      }
      pushToast("success", res.message);
      setDisputeTarget(null);
      router.refresh();
    } finally {
      setActionBusy(false);
    }
  }

  function applyFilterParam(updates: Record<string, string | null>) {
    const next = new URLSearchParams(searchParams.toString());
    for (const [k, v] of Object.entries(updates)) {
      if (!v) next.delete(k);
      else next.set(k, v);
    }
    const qs = next.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname);
  }

  function toggleExpanded(id: string) {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  function renderSettlementCard(item: SettlementRecordItem) {
    return (
      <SettlementRecordCard
        key={item.id}
        item={item}
        currentUserId={data.currentUserId}
        isExpanded={Boolean(expandedIds[item.id])}
        onToggleExpand={() => toggleExpanded(item.id)}
        onConfirm={() => setConfirmTarget(item)}
        onDispute={() => {
          setDisputeTarget(item);
          setDisputeError(null);
        }}
        onCancel={() => setCancelTarget(item)}
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Honesty / Verification Boundary Notice */}
      <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
        <p className="leading-relaxed">
          <span className="font-semibold text-slate-900">Confirmation Ledger Only: </span>
          Reporting a repayment records a claim by the payer; TripSplit does not verify bank, UPI,
          or card transfers automatically. Outstanding balances update{" "}
          <span className="font-semibold">only after the receiver confirms receipt</span>. Disputed
          and cancelled settlements never affect balances.
        </p>
      </div>

      {/* Section A: Outstanding Balances Summary (Stage 06 Engine) */}
      <SettlementBalancesSummary
        tripId={data.tripId}
        baseCurrency={data.baseCurrency}
        pendingCount={data.pendingSettlements.length}
        balances={data.balances}
      />

      {/* Sections B & C: Suggested Repayments + Record a Repayment */}
      <SettlementRepaymentGrid data={data} />

      {/* Section D: Pending Confirmation */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
              <Clock className="h-4 w-4 text-amber-600" aria-hidden="true" />
              <span>Pending Confirmation ({data.pendingSettlements.length})</span>
            </h2>
            <p className="text-xs text-slate-500">
              Only the receiver can confirm receipt or dispute. Only the payer/creator can cancel.
            </p>
          </div>
        </div>

        {data.pendingSettlements.length === 0 ? (
          <EmptyState
            icon={<Clock className="h-6 w-6" aria-hidden="true" />}
            title="No pending settlements awaiting confirmation"
            description="Reported repayments appear here until the receiver confirms receipt or disputes, or the payer cancels."
          />
        ) : (
          <div className="space-y-3">{data.pendingSettlements.map(renderSettlementCard)}</div>
        )}
      </div>

      {/* Section E & F: Settlement History & Filters */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
              <History className="h-4 w-4 text-slate-500" aria-hidden="true" />
              <span>
                Settlement History ({data.historySettlements.length}
                {data.allHistoryCount !== data.historySettlements.length
                  ? ` of ${data.allHistoryCount}`
                  : ""}
                )
              </span>
            </h2>
            <p className="text-xs text-slate-500">
              Immutable ledger of confirmed, disputed, and cancelled settlements with full audit
              history.
            </p>
          </div>
        </div>

        {/* History Filters */}
        <Card>
          <CardContent className="p-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <div>
                <label
                  htmlFor="filter-status"
                  className="mb-1 block text-[11px] font-semibold text-slate-600"
                >
                  Status
                </label>
                <select
                  id="filter-status"
                  value={data.appliedFilters.status ?? ""}
                  onChange={(e) => applyFilterParam({ status: e.target.value || null })}
                  className="flex h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-900"
                >
                  <option value="">All history statuses</option>
                  <option value="confirmed">Confirmed Receipt</option>
                  <option value="disputed">Disputed</option>
                  <option value="cancelled">Cancelled</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="filter-payer"
                  className="mb-1 block text-[11px] font-semibold text-slate-600"
                >
                  Payer
                </label>
                <select
                  id="filter-payer"
                  value={data.appliedFilters.fromUserId ?? ""}
                  onChange={(e) => applyFilterParam({ fromUserId: e.target.value || null })}
                  className="flex h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-900"
                >
                  <option value="">Any payer</option>
                  {data.members.map((m) => (
                    <option key={m.userId} value={m.userId}>
                      {m.fullName}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="filter-receiver"
                  className="mb-1 block text-[11px] font-semibold text-slate-600"
                >
                  Receiver
                </label>
                <select
                  id="filter-receiver"
                  value={data.appliedFilters.toUserId ?? ""}
                  onChange={(e) => applyFilterParam({ toUserId: e.target.value || null })}
                  className="flex h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-900"
                >
                  <option value="">Any receiver</option>
                  {data.members.map((m) => (
                    <option key={m.userId} value={m.userId}>
                      {m.fullName}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="filter-from-date"
                  className="mb-1 block text-[11px] font-semibold text-slate-600"
                >
                  From Date
                </label>
                <Input
                  id="filter-from-date"
                  type="date"
                  value={data.appliedFilters.fromDate ?? ""}
                  onChange={(e) => applyFilterParam({ fromDate: e.target.value || null })}
                  className="h-9 text-xs"
                />
              </div>

              <div>
                <label
                  htmlFor="filter-to-date"
                  className="mb-1 block text-[11px] font-semibold text-slate-600"
                >
                  To Date
                </label>
                <div className="flex items-center gap-1.5">
                  <Input
                    id="filter-to-date"
                    type="date"
                    value={data.appliedFilters.toDate ?? ""}
                    onChange={(e) => applyFilterParam({ toDate: e.target.value || null })}
                    className="h-9 text-xs"
                  />
                  {data.appliedFilters.status ||
                  data.appliedFilters.fromUserId ||
                  data.appliedFilters.toUserId ||
                  data.appliedFilters.fromDate ||
                  data.appliedFilters.toDate ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        applyFilterParam({
                          status: null,
                          fromUserId: null,
                          toUserId: null,
                          fromDate: null,
                          toDate: null,
                        })
                      }
                      aria-label="Clear settlement filters"
                      className="h-9 shrink-0 px-2.5 text-xs"
                    >
                      <Filter className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  ) : null}
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        {data.historySettlements.length === 0 ? (
          <EmptyState
            icon={<History className="h-6 w-6" aria-hidden="true" />}
            title="No historical settlements matching these filters"
            description="Confirmed, disputed, and cancelled settlements remain preserved here for auditability."
          />
        ) : (
          <div className="space-y-3">{data.historySettlements.map(renderSettlementCard)}</div>
        )}
      </div>

      {/* Confirmation Dialog: Receiver Confirm Receipt */}
      <ConfirmDialog
        open={Boolean(confirmTarget)}
        title="Confirm Settlement Receipt?"
        description={
          confirmTarget
            ? `Confirm you actually received ${formatMinorCurrency(confirmTarget.amountMinor, confirmTarget.currency)} from ${confirmTarget.fromUserName}. Confirmed settlements update trip balances immediately and cannot be cancelled later.`
            : ""
        }
        confirmLabel="Confirm Receipt"
        confirmVariant="default"
        busy={actionBusy}
        onConfirm={handleConfirmReceipt}
        onClose={() => setConfirmTarget(null)}
      />

      {/* Confirmation Dialog: Payer Cancel Pending Settlement */}
      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title="Cancel Reported Settlement?"
        description={
          cancelTarget
            ? `Cancel your pending repayment claim of ${formatMinorCurrency(cancelTarget.amountMinor, cancelTarget.currency)} to ${cancelTarget.toUserName}? The cancelled record stays visible in audit history and cannot be reactivated.`
            : ""
        }
        confirmLabel="Cancel Settlement"
        confirmVariant="destructive"
        busy={actionBusy}
        onConfirm={handleCancelSettlement}
        onClose={() => setCancelTarget(null)}
      />

      {/* Dispute Reason Dialog: Receiver Dispute */}
      <DisputeSettlementDialog
        key={disputeTarget?.id ?? "none"}
        target={disputeTarget}
        busy={actionBusy}
        error={disputeError}
        onSubmit={handleSubmitDispute}
        onClose={() => setDisputeTarget(null)}
      />
    </div>
  );
}
