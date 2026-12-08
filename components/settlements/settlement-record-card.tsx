"use client";

import { AlertOctagon, ArrowRight, Ban, CheckCircle2, ChevronDown, ChevronUp } from "lucide-react";
import { SettlementStatusBadge } from "@/components/settlements/settlement-status-badge";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { formatDateTime, formatMinorCurrency, getInitials } from "@/lib/utils";
import type { SettlementRecordItem } from "@/services/settlements.service";

interface SettlementRecordCardProps {
  item: SettlementRecordItem;
  currentUserId: string;
  isExpanded: boolean;
  onToggleExpand: () => void;
  onConfirm: () => void;
  onDispute: () => void;
  onCancel: () => void;
}

export function SettlementRecordCard({
  item,
  currentUserId,
  isExpanded,
  onToggleExpand,
  onConfirm,
  onDispute,
  onCancel,
}: SettlementRecordCardProps) {
  return (
    <Card className="overflow-hidden">
      <CardContent className="space-y-3 p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5">
                <Avatar initials={getInitials(item.fromUserName)} size="sm" />
                <span className="text-sm font-semibold text-slate-900">
                  {item.fromUserName}
                  {item.fromUserId === currentUserId ? " (You)" : ""}
                </span>
              </div>
              <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
              <div className="flex items-center gap-1.5">
                <Avatar initials={getInitials(item.toUserName)} size="sm" />
                <span className="text-sm font-semibold text-slate-900">
                  {item.toUserName}
                  {item.toUserId === currentUserId ? " (You)" : ""}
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
                onClick={onConfirm}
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
                onClick={onDispute}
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
                onClick={onCancel}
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
              onClick={onToggleExpand}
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
                    {item.cancelledByName ?? item.fromUserName} · {formatDateTime(item.cancelledAt)}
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
