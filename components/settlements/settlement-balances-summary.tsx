"use client";

import Link from "next/link";
import { AlertTriangle, Scale, ShieldCheck } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn, formatMinorCurrency, getInitials } from "@/lib/utils";
import type { TripSettlementsWorkspaceData } from "@/services/settlements.service";

export function SettlementBalancesSummary({
  tripId,
  baseCurrency,
  pendingCount,
  balances,
}: {
  tripId: string;
  baseCurrency: string;
  pendingCount: number;
  balances: TripSettlementsWorkspaceData["balances"];
}) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
          <Scale className="h-4 w-4 text-slate-500" aria-hidden="true" />
          <span>Outstanding Balances</span>
        </h2>
        <Link href={`/trips/${tripId}/balances`}>
          <Button variant="outline" size="sm" className="text-xs">
            View Full Balance Breakdown
          </Button>
        </Link>
      </div>

      {!balances.ok ? (
        <Card className="border-red-200 bg-red-50/70">
          <CardContent className="flex items-start gap-3 p-4 text-sm text-red-900">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
            <div>
              <p className="font-semibold">Reconciliation Failure Detected</p>
              <p className="text-xs">{balances.reconciliationError.message}</p>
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
                  {formatMinorCurrency(balances.summary.totalOutstandingMinor, baseCurrency)}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-slate-500">
                {balances.summary.oweCount} owe · {balances.summary.receiveCount} receive
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-1.5">
                <CardDescription>Pending Confirmation</CardDescription>
                <CardTitle className="font-mono text-2xl text-amber-700">{pendingCount}</CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-slate-500">
                Excluded from net balances until confirmed
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-1.5">
                <CardDescription>Confirmed Settlements</CardDescription>
                <CardTitle className="font-mono text-2xl text-emerald-700">
                  {balances.summary.confirmedSettlementCount}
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
                Net Sum: {formatMinorCurrency(0, baseCurrency)}
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {balances.summary.memberBalances.map((m) => (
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
                  {formatMinorCurrency(Math.abs(m.netMinor), baseCurrency)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
