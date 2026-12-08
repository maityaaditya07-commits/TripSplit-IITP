"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ArrowLeftRight, ArrowRight, CheckCircle2, Loader2, Send, Sparkles } from "lucide-react";
import { recordSettlementAction } from "@/app/(dashboard)/trips/[tripId]/settlements/actions";
import { useToast } from "@/components/shared/toast-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { minorToEditableMajorString, parseMajorAmountToMinor } from "@/engines/money";
import { formatMinorCurrency } from "@/lib/utils";
import type { TripSettlementsWorkspaceData } from "@/services/settlements.service";

function generateIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `settle-${crypto.randomUUID()}`;
  }
  return `settle-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

export function SettlementRepaymentGrid({
  data,
}: {
  data: Pick<
    TripSettlementsWorkspaceData,
    | "tripId"
    | "baseCurrency"
    | "currentUserId"
    | "tripStatus"
    | "canRecordSettlement"
    | "members"
    | "balances"
  >;
}) {
  const router = useRouter();
  const { pushToast } = useToast();

  const otherMembers = data.members.filter((m) => m.userId !== data.currentUserId);
  const currentUserName =
    data.members.find((m) => m.userId === data.currentUserId)?.fullName ?? "You";

  const [receiverId, setReceiverId] = React.useState(otherMembers[0]?.userId ?? "");
  const [amountInput, setAmountInput] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [formError, setFormError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const idempotencyKeyRef = React.useRef<string | null>(null);
  const recordFormSectionRef = React.useRef<HTMLDivElement>(null);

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

  return (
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
            Direct repayment suggestions from current confirmed balances. Pre-filling never submits
            automatically.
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
  );
}
