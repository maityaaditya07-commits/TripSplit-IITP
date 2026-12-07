"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  AlertOctagon,
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  Ban,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Filter,
  History,
  Info,
  Loader2,
  Scale,
  Send,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import {
  cancelSettlementAction,
  confirmSettlementAction,
  disputeSettlementAction,
  recordSettlementAction,
} from "@/app/(dashboard)/trips/[tripId]/settlements/actions";
import { SettlementStatusBadge } from "@/components/settlements/settlement-status-badge";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { EmptyState } from "@/components/shared/empty-state";
import { useToast } from "@/components/shared/toast-provider";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { minorToEditableMajorString, parseMajorAmountToMinor } from "@/engines/money";
import { cn, formatMinorCurrency } from "@/lib/utils";
import type {
  SettlementRecordItem,
  TripSettlementsWorkspaceData,
} from "@/services/settlements.service";

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]?.[0] ?? ""}${parts[1]?.[0] ?? ""}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase() || "TM";
}

function formatDateTime(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

function generateIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `settle-${crypto.randomUUID()}`;
  }
  return `settle-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

export function SettlementsWorkspace({ data }: { data: TripSettlementsWorkspaceData }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { pushToast } = useToast();

  const otherMembers = React.useMemo(
    () => data.members.filter((m) => m.userId !== data.currentUserId),
    [data.members, data.currentUserId]
  );
  const currentUserName =
    data.members.find((m) => m.userId === data.currentUserId)?.fullName ?? "You";

  const [receiverId, setReceiverId] = React.useState(otherMembers[0]?.userId ?? "");
  const [amountInput, setAmountInput] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [formError, setFormError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const idempotencyKeyRef = React.useRef<string | null>(null);
  const recordFormSectionRef = React.useRef<HTMLDivElement | null>(null);

  const [expandedIds, setExpandedIds] = React.useState<Record<string, boolean>>({});
  const [confirmTarget, setConfirmTarget] = React.useState<SettlementRecordItem | null>(null);
  const [cancelTarget, setCancelTarget] = React.useState<SettlementRecordItem | null>(null);
  const [disputeTarget, setDisputeTarget] = React.useState<SettlementRecordItem | null>(null);
  const [disputeReason, setDisputeReason] = React.useState("");
  const [disputeError, setDisputeError] = React.useState<string | null>(null);
  const [actionBusy, setActionBusy] = React.useState(false);

  function resetDraftKey() {
    idempotencyKeyRef.current = null;
  }

  function handlePrefillFromSuggestion(toUserId: string, amountMinor: number, toUserName: string) {
    setReceiverId(toUserId);
    setAmountInput(minorToEditableMajorString(amountMinor, data.baseCurrency));
    setNotes(`Suggested repayment to ${toUserName}`);
    setFormError(null);
    resetDraftKey();
    recordFormSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  async function handleRecordSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting || !data.canRecordSettlement) return;
    setFormError(null);

    if (!receiverId) {
      setFormError("Select the member who received your repayment.");
      return;
    }

    const parsedAmount = parseMajorAmountToMinor(amountInput, data.baseCurrency);
    if (!parsedAmount.ok) {
      setFormError(parsedAmount.error);
      return;
    }
    if (parsedAmount.amountMinor <= 0) {
      setFormError("Repayment amount must be greater than zero.");
      return;
    }

    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = generateIdempotencyKey();
    }

    setSubmitting(true);
    try {
      const res = await recordSettlementAction({
        tripId: data.tripId,
        toUserId: receiverId,
        amountMinor: parsedAmount.amountMinor,
        currency: data.baseCurrency,
        notes: notes.trim(),
        idempotencyKey: idempotencyKeyRef.current,
      });

      if (!res.ok) {
        setFormError(res.message);
        pushToast("error", res.message);
        return;
      }

      pushToast("success", res.message);
      setAmountInput("");
      setNotes("");
      resetDraftKey();
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  }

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

  async function handleSubmitDispute(e: React.FormEvent) {
    e.preventDefault();
    if (!disputeTarget || actionBusy) return;
    const clean = disputeReason.trim();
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
      setDisputeReason("");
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
    const isExpanded = Boolean(expandedIds[item.id]);

    return (
      <Card key={item.id} className="overflow-hidden">
        <CardContent className="space-y-3 p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1.5">
                  <Avatar initials={getInitials(item.fromUserName)} size="sm" />
                  <span className="text-sm font-semibold text-slate-900">
                    {item.fromUserName}
                    {item.fromUserId === data.currentUserId ? " (You)" : ""}
                  </span>
                </div>
                <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                <div className="flex items-center gap-1.5">
                  <Avatar initials={getInitials(item.toUserName)} size="sm" />
                  <span className="text-sm font-semibold text-slate-900">
                    {item.toUserName}
                    {item.toUserId === data.currentUserId ? " (You)" : ""}
                  </span>
                </div>
                <SettlementStatusBadge status={item.status} />
              </div>

              <p className="text-xs text-slate-500">
                Reported {formatDateTime(item.createdAt)}
                {item.notes ? ` · "${item.notes}"` : ""}
              </p>

              {item.status === "disputed" && item.disputeReason ? (
                <p className="rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs text-red-900">
                  <span className="font-semibold">Dispute reason: </span>
                  {item.disputeReason}
                </p>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-2 sm:justify-end">
              <span className="font-mono text-base font-bold text-slate-900">
                {formatMinorCurrency(item.amountMinor, item.currency)}
              </span>

              {item.canConfirm ? (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setConfirmTarget(item)}
                  className="gap-1 bg-emerald-600 text-xs text-white hover:bg-emerald-700"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Confirm Receipt</span>
                </Button>
              ) : null}

              {item.canDispute ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setDisputeTarget(item);
                    setDisputeReason("");
                    setDisputeError(null);
                  }}
                  className="gap-1 border-red-200 text-xs text-red-700 hover:bg-red-50"
                >
                  <AlertOctagon className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Dispute</span>
                </Button>
              ) : null}

              {item.canCancel ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setCancelTarget(item)}
                  className="gap-1 text-xs text-slate-700"
                >
                  <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Cancel</span>
                </Button>
              ) : null}

              <Button
                type="button"
                size="sm"
                variant="outline"
                aria-expanded={isExpanded}
                onClick={() => toggleExpanded(item.id)}
                className="gap-1 text-xs"
              >
                <span>{isExpanded ? "Hide details" : "Inspect"}</span>
                {isExpanded ? (
                  <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </Button>
            </div>
          </div>

          {isExpanded ? (
            <div className="space-y-3 border-t border-slate-200/80 pt-3 text-xs">
              <dl className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <dt className="text-slate-400">Original Amount</dt>
                  <dd className="font-mono font-semibold text-slate-900">
                    {formatMinorCurrency(item.amountMinor, item.currency)} ({item.currency})
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-400">Reported By / Payer</dt>
                  <dd className="font-medium text-slate-800">{item.fromUserName}</dd>
                </div>
                <div>
                  <dt className="text-slate-400">Intended Receiver</dt>
                  <dd className="font-medium text-slate-800">{item.toUserName}</dd>
                </div>
                <div>
                  <dt className="text-slate-400">Version & Record ID</dt>
                  <dd className="font-mono text-slate-600">
                    v{item.version} · {item.id.slice(0, 8)}
                  </dd>
                </div>
                {item.confirmedAt ? (
                  <div>
                    <dt className="text-slate-400">Confirmed</dt>
                    <dd className="text-emerald-800">
                      {item.confirmedByName ?? item.toUserName} · {formatDateTime(item.confirmedAt)}
                    </dd>
                  </div>
                ) : null}
                {item.disputedAt ? (
                  <div>
                    <dt className="text-slate-400">Disputed</dt>
                    <dd className="text-red-800">
                      {item.disputedByName ?? item.toUserName} · {formatDateTime(item.disputedAt)}
                    </dd>
                  </div>
                ) : null}
                {item.cancelledAt ? (
                  <div>
                    <dt className="text-slate-400">Cancelled</dt>
                    <dd className="text-slate-700">
                      {item.cancelledByName ?? item.fromUserName} ·{" "}
                      {formatDateTime(item.cancelledAt)}
                    </dd>
                  </div>
                ) : null}
              </dl>

              <div>
                <h4 className="mb-1.5 font-semibold text-slate-800">
                  Audit Events ({item.auditEvents.length})
                </h4>
                {item.auditEvents.length === 0 ? (
                  <p className="text-slate-500">No audit log rows linked to this record.</p>
                ) : (
                  <ul className="space-y-1">
                    {item.auditEvents.map((ev) => (
                      <li
                        key={ev.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-slate-50 px-2.5 py-1.5"
                      >
                        <span>
                          <span className="font-medium text-slate-900">{ev.title}</span> —{" "}
                          <span className="text-slate-600">{ev.detail}</span>
                        </span>
                        <span className="text-[11px] text-slate-400">
                          {formatDateTime(ev.createdAt)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>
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
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
            <Scale className="h-4 w-4 text-slate-500" aria-hidden="true" />
            <span>Outstanding Balances</span>
          </h2>
          <Link href={`/trips/${data.tripId}/balances`}>
            <Button variant="outline" size="sm" className="text-xs">
              View Full Balance Breakdown
            </Button>
          </Link>
        </div>

        {!data.balances.ok ? (
          <Card className="border-red-200 bg-red-50/70">
            <CardContent className="flex items-start gap-3 p-4 text-sm text-red-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
              <div>
                <p className="font-semibold">Reconciliation Failure Detected</p>
                <p className="text-xs">{data.balances.reconciliationError.message}</p>
              </div>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Card>
                <CardHeader className="pb-1.5">
                  <CardDescription>Total Outstanding to Settle</CardDescription>
                  <CardTitle className="font-mono text-2xl text-slate-900">
                    {formatMinorCurrency(
                      data.balances.summary.totalOutstandingMinor,
                      data.baseCurrency
                    )}
                  </CardTitle>
                </CardHeader>
                <CardContent className="text-xs text-slate-500">
                  {data.balances.summary.oweCount} owe · {data.balances.summary.receiveCount}{" "}
                  receive
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-1.5">
                  <CardDescription>Pending Confirmation</CardDescription>
                  <CardTitle className="font-mono text-2xl text-amber-700">
                    {data.pendingSettlements.length}
                  </CardTitle>
                </CardHeader>
                <CardContent className="text-xs text-slate-500">
                  Excluded from net balances until confirmed
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-1.5">
                  <CardDescription>Confirmed Settlements</CardDescription>
                  <CardTitle className="font-mono text-2xl text-emerald-700">
                    {data.balances.summary.confirmedSettlementCount}
                  </CardTitle>
                </CardHeader>
                <CardContent className="text-xs text-slate-500">
                  Reconciled once into member balances
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-1.5">
                  <CardDescription>Reconciliation Check</CardDescription>
                  <CardTitle className="flex items-center gap-1.5 text-lg text-emerald-800">
                    <ShieldCheck className="h-5 w-5" aria-hidden="true" />
                    <span>Zero-Sum Verified</span>
                  </CardTitle>
                </CardHeader>
                <CardContent className="font-mono text-xs text-slate-500">
                  Net Sum: {formatMinorCurrency(0, data.baseCurrency)}
                </CardContent>
              </Card>
            </div>

            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {data.balances.summary.memberBalances.map((m) => (
                <div
                  key={m.userId}
                  className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/90 bg-white px-3.5 py-2.5 text-sm"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Avatar initials={getInitials(m.fullName)} size="sm" />
                    <div className="min-w-0">
                      <p className="truncate font-medium text-slate-900">
                        {m.fullName}
                        {m.isCurrentUser ? " (You)" : ""}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {m.netMinor < 0
                          ? "Owes money"
                          : m.netMinor > 0
                            ? "Should receive"
                            : m.hasActivity
                              ? "Settled"
                              : "No expense activity"}
                      </p>
                    </div>
                  </div>
                  <span
                    className={cn(
                      "shrink-0 font-mono text-sm font-bold",
                      m.netMinor > 0
                        ? "text-emerald-700"
                        : m.netMinor < 0
                          ? "text-amber-700"
                          : "text-slate-600"
                    )}
                  >
                    {m.netMinor > 0 ? "+" : m.netMinor < 0 ? "-" : ""}
                    {formatMinorCurrency(Math.abs(m.netMinor), data.baseCurrency)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Sections B & C: Suggested Repayments + Record a Repayment */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Section B: Suggested Repayments */}
        <Card className="lg:col-span-6">
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <Sparkles className="h-4 w-4 text-[var(--brand-blue)]" aria-hidden="true" />
                <span>Suggested Repayments</span>
              </CardTitle>
              <Badge variant="outline">Pre-fill only</Badge>
            </div>
            <CardDescription>
              Direct repayment suggestions from current confirmed balances. Pre-filling never
              submits automatically.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {!data.balances.ok ? (
              <p className="text-xs text-red-700">
                Suggested repayments are unavailable while reconciliation has errors.
              </p>
            ) : data.balances.simplification.transfers.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-4 text-center text-xs text-slate-600">
                <CheckCircle2
                  className="mx-auto mb-1.5 h-5 w-5 text-emerald-600"
                  aria-hidden="true"
                />
                All confirmed balances are currently at zero.
              </div>
            ) : (
              <ul className="space-y-2.5">
                {data.balances.simplification.transfers.map((t, idx) => {
                  const isCurrentUserPayer = t.fromUserId === data.currentUserId;
                  return (
                    <li
                      key={`${t.fromUserId}-${t.toUserId}-${idx}`}
                      className="flex flex-col gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50/60 p-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-slate-900">
                          <span>{t.fromUserName}</span>
                          <ArrowRight className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                          <span>{t.toUserName}</span>
                        </div>
                        <p className="mt-0.5 text-xs text-slate-600">{t.explanation}</p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="font-mono text-sm font-bold text-slate-900">
                          {formatMinorCurrency(t.amountMinor, data.baseCurrency)}
                        </span>
                        {isCurrentUserPayer && data.canRecordSettlement ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              handlePrefillFromSuggestion(t.toUserId, t.amountMinor, t.toUserName)
                            }
                            className="bg-white text-xs"
                          >
                            Pre-fill
                          </Button>
                        ) : (
                          <Badge variant="outline" className="text-[10px] text-slate-500">
                            {isCurrentUserPayer ? "Read-only" : `For ${t.fromUserName}`}
                          </Badge>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>

        {/* Section C: Record a Repayment Form */}
        <Card ref={recordFormSectionRef} className="lg:col-span-6">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ArrowLeftRight className="h-4 w-4 text-slate-600" aria-hidden="true" />
              <span>Record a Repayment</span>
            </CardTitle>
            <CardDescription>
              Report a payment you sent to a trip member. Status starts as{" "}
              <span className="font-medium text-slate-800">Reported (Pending)</span> until the
              receiver confirms receipt.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {!data.canRecordSettlement ? (
              <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
                {data.tripStatus === "archived"
                  ? "This trip is archived and read-only. New settlements cannot be recorded."
                  : "At least two trip members are required before recording settlements."}
              </div>
            ) : (
              <form onSubmit={handleRecordSubmit} className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="settlement-payer"
                      className="mb-1.5 block text-xs font-semibold text-slate-700"
                    >
                      Payer (You)
                    </label>
                    <Input
                      id="settlement-payer"
                      value={`${currentUserName} (Authenticated User)`}
                      readOnly
                      disabled
                      className="bg-slate-50 text-slate-600"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="settlement-receiver"
                      className="mb-1.5 block text-xs font-semibold text-slate-700"
                    >
                      Receiver
                    </label>
                    <select
                      id="settlement-receiver"
                      value={receiverId}
                      onChange={(e) => {
                        setReceiverId(e.target.value);
                        resetDraftKey();
                      }}
                      className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-zinc-950 focus:ring-2 focus:ring-blue-500/30 focus:outline-none"
                    >
                      {otherMembers.map((m) => (
                        <option key={m.userId} value={m.userId}>
                          {m.fullName}
                          {m.status === "left" ? " (Left trip)" : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="sm:col-span-2">
                    <label
                      htmlFor="settlement-amount"
                      className="mb-1.5 block text-xs font-semibold text-slate-700"
                    >
                      Amount ({data.baseCurrency})
                    </label>
                    <Input
                      id="settlement-amount"
                      inputMode="decimal"
                      placeholder={data.baseCurrency === "JPY" ? "500" : "500.00"}
                      value={amountInput}
                      onChange={(e) => {
                        setAmountInput(e.target.value);
                        resetDraftKey();
                      }}
                      required
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="settlement-currency"
                      className="mb-1.5 block text-xs font-semibold text-slate-700"
                    >
                      Currency
                    </label>
                    <Input
                      id="settlement-currency"
                      value={data.baseCurrency}
                      readOnly
                      disabled
                      className="bg-slate-50 font-mono text-slate-700"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="settlement-notes"
                    className="mb-1.5 block text-xs font-semibold text-slate-700"
                  >
                    Optional Note (reference / method)
                  </label>
                  <Input
                    id="settlement-notes"
                    placeholder="e.g., Bank transfer / cash after dinner"
                    maxLength={500}
                    value={notes}
                    onChange={(e) => {
                      setNotes(e.target.value);
                      resetDraftKey();
                    }}
                  />
                </div>

                {formError ? (
                  <p role="alert" className="text-xs font-medium text-red-600">
                    {formError}
                  </p>
                ) : null}

                <Button type="submit" disabled={submitting} className="w-full gap-2 sm:w-auto">
                  {submitting ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Send className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>{submitting ? "Recording..." : "Record Repayment"}</span>
                </Button>
              </form>
            )}
          </CardContent>
        </Card>
      </div>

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
      {disputeTarget ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="dispute-dialog-title"
        >
          <div
            className="fixed inset-0 bg-slate-950/55 backdrop-blur-[1px]"
            onClick={() => {
              if (!actionBusy) setDisputeTarget(null);
            }}
          />
          <div className="relative z-10 w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-xl sm:p-6">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 id="dispute-dialog-title" className="text-base font-semibold text-slate-900">
                  Dispute Settlement Claim
                </h3>
                <p className="mt-1 text-xs text-slate-600">
                  Flagging{" "}
                  <span className="font-mono font-semibold">
                    {formatMinorCurrency(disputeTarget.amountMinor, disputeTarget.currency)}
                  </span>{" "}
                  claimed by {disputeTarget.fromUserName} preserves the record in audit history
                  without altering balances.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close dispute dialog"
                disabled={actionBusy}
                onClick={() => setDisputeTarget(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSubmitDispute} className="mt-4 space-y-3">
              <div>
                <label
                  htmlFor="dispute-reason-input"
                  className="mb-1.5 block text-xs font-semibold text-slate-700"
                >
                  Dispute Reason (required)
                </label>
                <textarea
                  id="dispute-reason-input"
                  rows={3}
                  maxLength={500}
                  value={disputeReason}
                  onChange={(e) => setDisputeReason(e.target.value)}
                  placeholder="e.g., Transfer was never received in my bank account or wrong amount."
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-zinc-950 focus:ring-2 focus:ring-blue-500/30 focus:outline-none"
                  required
                />
              </div>

              {disputeError ? (
                <p role="alert" className="text-xs font-medium text-red-600">
                  {disputeError}
                </p>
              ) : null}

              <div className="flex justify-end gap-2 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={actionBusy}
                  onClick={() => setDisputeTarget(null)}
                >
                  Keep Pending
                </Button>
                <Button
                  type="submit"
                  variant="destructive"
                  size="sm"
                  disabled={actionBusy}
                  className="gap-1.5"
                >
                  {actionBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                  <span>Submit Dispute</span>
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
