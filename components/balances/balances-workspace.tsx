"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Info,
  MinusCircle,
  Receipt,
  Scale,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import { ExpenseCategoryBadge } from "@/components/expenses/expense-category-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn, formatMinorCurrency } from "@/lib/utils";
import type { EnrichedMemberBalance, TripBalancesWorkspaceData } from "@/services/balances.service";

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]?.[0] ?? ""}${parts[1]?.[0] ?? ""}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase() || "TM";
}

function formatSignedMinorCurrency(amountMinor: number, currency: string): string {
  if (amountMinor > 0) {
    return `+${formatMinorCurrency(amountMinor, currency)}`;
  }
  if (amountMinor < 0) {
    return `-${formatMinorCurrency(Math.abs(amountMinor), currency)}`;
  }
  return formatMinorCurrency(0, currency);
}

function formatExpenseDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}

function MemberStatusBadge({ member }: { member: EnrichedMemberBalance }) {
  if (member.status === "owes") {
    return (
      <Badge variant="outline" className="gap-1 border-amber-300 bg-amber-50 text-amber-800">
        <ArrowUpRight className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span>Owes money</span>
      </Badge>
    );
  }
  if (member.status === "receives") {
    return (
      <Badge variant="success" className="gap-1">
        <ArrowDownLeft className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span>Receives money</span>
      </Badge>
    );
  }
  if (member.hasActivity) {
    return (
      <Badge variant="secondary" className="gap-1">
        <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-600" aria-hidden="true" />
        <span>Settled</span>
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="gap-1 text-slate-600">
      <MinusCircle className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
      <span>No expense activity</span>
    </Badge>
  );
}

export function BalancesWorkspace({ data }: { data: TripBalancesWorkspaceData }) {
  const [expandedMembers, setExpandedMembers] = React.useState<Record<string, boolean>>({});

  function toggleMember(userId: string) {
    setExpandedMembers((prev) => ({
      ...prev,
      [userId]: !prev[userId],
    }));
  }

  // Critical reconciliation gate: never show fabricated or unreconciled figures
  if (!data.ok) {
    const { reconciliationError } = data;
    return (
      <div className="space-y-4">
        <Card className="border-red-200 bg-red-50/70">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-red-900">
              <AlertTriangle className="h-5 w-5 shrink-0 text-red-600" aria-hidden="true" />
              <span>Financial Reconciliation Failed</span>
            </CardTitle>
            <CardDescription className="text-red-800">
              TripSplit detected an accounting mismatch and withheld un-reconciled balances instead
              of silently adjusting financial records.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-sm text-red-950">
            <div className="rounded-lg border border-red-200 bg-white p-3.5">
              <p className="font-mono text-xs font-semibold text-red-700">
                {reconciliationError.code}
              </p>
              <p className="mt-1 text-sm text-slate-800">{reconciliationError.message}</p>
              {reconciliationError.diagnostics ? (
                <dl className="mt-3 grid gap-2 border-t border-slate-100 pt-3 font-mono text-xs text-slate-600 sm:grid-cols-2">
                  <div>
                    <dt className="text-slate-400">Trip ID</dt>
                    <dd className="break-all">{reconciliationError.diagnostics.tripId}</dd>
                  </div>
                  {reconciliationError.diagnostics.expenseId ? (
                    <div>
                      <dt className="text-slate-400">Expense ID</dt>
                      <dd className="break-all">{reconciliationError.diagnostics.expenseId}</dd>
                    </div>
                  ) : null}
                  {reconciliationError.diagnostics.expectedMinor !== undefined ? (
                    <div>
                      <dt className="text-slate-400">Expected (minor)</dt>
                      <dd>{reconciliationError.diagnostics.expectedMinor}</dd>
                    </div>
                  ) : null}
                  {reconciliationError.diagnostics.actualMinor !== undefined ? (
                    <div>
                      <dt className="text-slate-400">Actual (minor)</dt>
                      <dd>{reconciliationError.diagnostics.actualMinor}</dd>
                    </div>
                  ) : null}
                </dl>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-2">
              <Link href={`/trips/${data.tripId}/expenses`}>
                <Button variant="outline" size="sm" className="gap-1.5">
                  <Receipt className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Inspect Trip Expenses</span>
                </Button>
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  const { summary, simplification, baseCurrency } = data;
  const zeroFormatted = formatMinorCurrency(0, baseCurrency);

  return (
    <div className="space-y-6">
      {/* Reconciliation Status Banner */}
      <div className="flex flex-col justify-between gap-3 rounded-xl border border-emerald-200/90 bg-emerald-50/60 px-4 py-3.5 sm:flex-row sm:items-center">
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" aria-hidden="true" />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-semibold text-emerald-950">Financially Reconciled</p>
              <Badge variant="success">Sum = {zeroFormatted}</Badge>
              {summary.excludedVoidedCount > 0 ? (
                <Badge variant="outline" className="border-slate-300 bg-white text-slate-700">
                  {summary.excludedVoidedCount} voided excluded
                </Badge>
              ) : null}
            </div>
            <p className="mt-0.5 text-xs text-emerald-900">
              {summary.activeExpenseCount} active{" "}
              {summary.activeExpenseCount === 1 ? "expense" : "expenses"} checked · Total paid (
              <span className="font-mono font-medium">
                {formatMinorCurrency(summary.totalPaidMinor, baseCurrency)}
              </span>
              ) matches total assigned shares (
              <span className="font-mono font-medium">
                {formatMinorCurrency(summary.totalAssignedShareMinor, baseCurrency)}
              </span>
              ).
            </p>
          </div>
        </div>
        <Link href={`/trips/${data.tripId}/expenses`} className="shrink-0">
          <Button variant="outline" size="sm" className="gap-1.5 bg-white">
            <Receipt className="h-3.5 w-3.5" aria-hidden="true" />
            <span>View Expenses</span>
          </Button>
        </Link>
      </div>

      {/* Stage 07 Settlement Boundary Notice (shown if settlement rows exist) */}
      {summary.unconfirmedSettlementCount > 0 ||
      summary.confirmedSettlementCount > 0 ||
      summary.disputedSettlementCount > 0 ? (
        <div className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
          <p>
            Settlement ledger:{" "}
            {summary.confirmedSettlementCount > 0
              ? `${summary.confirmedSettlementCount} confirmed settlement(s) are reflected once in net balances. `
              : ""}
            {summary.unconfirmedSettlementCount > 0
              ? `${summary.unconfirmedSettlementCount} pending ('recorded') settlement(s) are excluded until confirmed by the receiver. `
              : ""}
            {summary.disputedSettlementCount > 0
              ? `${summary.disputedSettlementCount} disputed settlement(s) remain excluded from net balances.`
              : ""}
          </p>
        </div>
      ) : null}

      {/* Top Financial KPI Summary Cards */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Trip Spending</CardDescription>
            <CardTitle className="font-mono text-2xl text-slate-900">
              {formatMinorCurrency(summary.totalSpentMinor, baseCurrency)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-slate-500">
            Across {summary.activeExpenseCount} active{" "}
            {summary.activeExpenseCount === 1 ? "expense" : "expenses"} ({baseCurrency})
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Outstanding</CardDescription>
            <CardTitle className="font-mono text-2xl text-slate-900">
              {formatMinorCurrency(summary.totalOutstandingMinor, baseCurrency)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-slate-500">
            {simplification.transferCount === 0
              ? "All member balances are currently at zero"
              : `${simplification.transferCount} suggested ${simplification.transferCount === 1 ? "transfer" : "transfers"} to settle`}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Owe / Receive Breakdown</CardDescription>
            <CardTitle className="text-2xl text-slate-900">
              {summary.oweCount} owe · {summary.receiveCount} receive
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-slate-500">
            Formula: Paid − Assigned expense shares
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Settled Members</CardDescription>
            <CardTitle className="text-2xl text-slate-900">
              {summary.settledCount} of {summary.memberBalances.length}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-slate-500">
            {summary.memberBalances.filter((m) => m.status === "settled" && m.hasActivity).length}{" "}
            balanced on expenses · {summary.memberBalances.filter((m) => !m.hasActivity).length}{" "}
            inactive
          </CardContent>
        </Card>
      </div>

      {/* Main Content Split: Member Balances & Suggested Repayments */}
      {summary.activeExpenseCount === 0 && summary.confirmedSettlementCount === 0 ? (
        <EmptyState
          icon={<Scale className="h-6 w-6" aria-hidden="true" />}
          title="No active expenses to reconcile yet"
          description="Record an expense on the Expenses tab to calculate member net balances and suggested repayments."
          action={
            <Link href={`/trips/${data.tripId}/expenses`}>
              <Button size="sm" className="gap-1.5">
                <Receipt className="h-4 w-4" aria-hidden="true" />
                <span>Go to Trip Expenses</span>
              </Button>
            </Link>
          }
        />
      ) : null}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left 7 columns: Individual Member Balances */}
        <div className="min-w-0 space-y-4 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
                <Users className="h-4 w-4 text-slate-500" aria-hidden="true" />
                <span>Individual Member Balances</span>
              </h2>
              <p className="text-xs text-slate-500">
                Every net balance traces directly to persisted expenses and split shares.
              </p>
            </div>
          </div>

          <div className="space-y-3">
            {summary.memberBalances.map((member) => {
              const isExpanded = Boolean(expandedMembers[member.userId]);
              const netColorClass =
                member.netMinor > 0
                  ? "text-emerald-700"
                  : member.netMinor < 0
                    ? "text-amber-700"
                    : "text-slate-700";

              return (
                <Card key={member.userId} className="overflow-hidden">
                  <CardContent className="p-4">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex min-w-0 items-center gap-3">
                        <Avatar initials={getInitials(member.fullName)} size="md" />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-sm font-semibold text-slate-900">
                              {member.fullName}
                            </span>
                            {member.isCurrentUser ? (
                              <Badge variant="default" className="text-[10px]">
                                You
                              </Badge>
                            ) : null}
                            {member.role === "admin" ? (
                              <Badge variant="violet" className="text-[10px]">
                                Admin
                              </Badge>
                            ) : null}
                            {member.membershipStatus === "left" ? (
                              <Badge variant="outline" className="text-[10px] text-slate-600">
                                Left trip
                              </Badge>
                            ) : null}
                            {member.periodCount > 1 ? (
                              <Badge variant="secondary" className="text-[10px]">
                                Rejoined ({member.periodCount}×)
                              </Badge>
                            ) : null}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-2">
                            <MemberStatusBadge member={member} />
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-4 sm:justify-end">
                        <div className="text-left sm:text-right">
                          <p className="text-[11px] font-medium text-slate-500 uppercase">
                            Net Balance
                          </p>
                          <p className={cn("font-mono text-base font-bold", netColorClass)}>
                            {formatSignedMinorCurrency(member.netMinor, baseCurrency)}
                          </p>
                        </div>

                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          aria-expanded={isExpanded}
                          onClick={() => toggleMember(member.userId)}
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

                    {/* Paid vs Assigned Share Summary Bar */}
                    <div className="mt-3 grid grid-cols-2 gap-2 rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 text-xs sm:grid-cols-3">
                      <div>
                        <span className="text-slate-500">Total Paid</span>
                        <p className="font-mono font-semibold text-slate-900">
                          {formatMinorCurrency(member.totalPaidMinor, baseCurrency)}
                        </p>
                      </div>
                      <div>
                        <span className="text-slate-500">Assigned Share</span>
                        <p className="font-mono font-semibold text-slate-900">
                          {formatMinorCurrency(member.totalShareMinor, baseCurrency)}
                        </p>
                      </div>
                      <div className="col-span-2 sm:col-span-1">
                        <span className="text-slate-500">Expense Net</span>
                        <p className="font-mono font-semibold text-slate-900">
                          {formatSignedMinorCurrency(member.expenseNetMinor, baseCurrency)}
                        </p>
                      </div>
                    </div>

                    {/* Expandable Traceable Audit Breakdown */}
                    {isExpanded ? (
                      <div className="mt-4 space-y-4 border-t border-slate-200/80 pt-4 text-xs">
                        <div className="rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-slate-700">
                          <span className="font-semibold text-slate-900">Balance formula: </span>
                          <span className="font-mono">
                            {formatMinorCurrency(member.totalPaidMinor, baseCurrency)} paid −{" "}
                            {formatMinorCurrency(member.totalShareMinor, baseCurrency)} shares
                            {member.confirmedSettlementPaidMinor > 0
                              ? ` + ${formatMinorCurrency(member.confirmedSettlementPaidMinor, baseCurrency)} settled out`
                              : ""}
                            {member.confirmedSettlementReceivedMinor > 0
                              ? ` − ${formatMinorCurrency(member.confirmedSettlementReceivedMinor, baseCurrency)} settled in`
                              : ""}{" "}
                            = {formatSignedMinorCurrency(member.netMinor, baseCurrency)}
                          </span>
                        </div>

                        <div className="grid gap-4 md:grid-cols-2">
                          <div>
                            <h3 className="mb-2 font-semibold text-slate-800">
                              Expenses Paid ({member.paidExpenses.length})
                            </h3>
                            {member.paidExpenses.length === 0 ? (
                              <p className="rounded-lg border border-dashed border-slate-200 p-3 text-slate-500">
                                No active expenses paid.
                              </p>
                            ) : (
                              <ul className="space-y-1.5">
                                {member.paidExpenses.map((exp) => (
                                  <li
                                    key={exp.expenseId}
                                    className="flex items-start justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/70 px-2.5 py-2"
                                  >
                                    <div className="min-w-0">
                                      <p className="truncate font-medium text-slate-900">
                                        {exp.title}
                                      </p>
                                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                        <ExpenseCategoryBadge category={exp.category} />
                                        <span className="text-[11px] text-slate-500">
                                          {formatExpenseDate(exp.expenseDate)}
                                        </span>
                                      </div>
                                    </div>
                                    <span className="shrink-0 font-mono font-semibold text-emerald-700">
                                      +{formatMinorCurrency(exp.amountMinor, baseCurrency)}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>

                          <div>
                            <h3 className="mb-2 font-semibold text-slate-800">
                              Assigned Expense Shares ({member.assignedShares.length})
                            </h3>
                            {member.assignedShares.length === 0 ? (
                              <p className="rounded-lg border border-dashed border-slate-200 p-3 text-slate-500">
                                No active expense shares assigned.
                              </p>
                            ) : (
                              <ul className="space-y-1.5">
                                {member.assignedShares.map((sh) => (
                                  <li
                                    key={sh.expenseId}
                                    className="flex items-start justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/70 px-2.5 py-2"
                                  >
                                    <div className="min-w-0">
                                      <p className="truncate font-medium text-slate-900">
                                        {sh.title}
                                      </p>
                                      <p className="mt-0.5 text-[11px] text-slate-500">
                                        Paid by {sh.paidByName} · Total{" "}
                                        <span className="font-mono">
                                          {formatMinorCurrency(sh.expenseAmountMinor, baseCurrency)}
                                        </span>
                                      </p>
                                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                        <ExpenseCategoryBadge category={sh.category} />
                                        {sh.isAdminOverride ? (
                                          <Badge variant="outline" className="text-[10px]">
                                            Admin override
                                          </Badge>
                                        ) : null}
                                      </div>
                                    </div>
                                    <span className="shrink-0 font-mono font-semibold text-amber-800">
                                      −{formatMinorCurrency(sh.shareMinor, baseCurrency)}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        </div>
                      </div>
                    ) : null}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </div>

        {/* Right 5 columns: Suggested Repayments (Debt Simplification) */}
        <div className="min-w-0 space-y-4 lg:col-span-5">
          <Card className="border-slate-200/90">
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Sparkles className="h-4 w-4 text-[var(--brand-blue)]" aria-hidden="true" />
                  <span>Suggested Repayments</span>
                </CardTitle>
                <Badge variant="outline">
                  {simplification.transferCount}{" "}
                  {simplification.transferCount === 1 ? "transfer" : "transfers"}
                </Badge>
              </div>
              <CardDescription>
                Recommendations only — viewing or following these does not create settlements or
                alter recorded balances.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {simplification.transfers.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-4 text-center text-xs text-slate-600">
                  <CheckCircle2
                    className="mx-auto mb-2 h-5 w-5 text-emerald-600"
                    aria-hidden="true"
                  />
                  <p className="font-medium text-slate-800">No repayments needed</p>
                  <p className="mt-1">All member net balances are currently zero.</p>
                </div>
              ) : (
                <ul className="space-y-2.5">
                  {simplification.transfers.map((transfer, idx) => (
                    <li
                      key={`${transfer.fromUserId}-${transfer.toUserId}-${idx}`}
                      className="rounded-xl border border-dashed border-slate-300 bg-slate-50/60 p-3.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <Avatar initials={getInitials(transfer.fromUserName)} size="sm" />
                          <span className="truncate text-sm font-semibold text-slate-900">
                            {transfer.fromUserName}
                          </span>
                          <ArrowRight
                            className="h-3.5 w-3.5 shrink-0 text-slate-400"
                            aria-hidden="true"
                          />
                          <Avatar initials={getInitials(transfer.toUserName)} size="sm" />
                          <span className="truncate text-sm font-semibold text-slate-900">
                            {transfer.toUserName}
                          </span>
                        </div>
                        <span className="shrink-0 font-mono text-sm font-bold text-slate-900">
                          {formatMinorCurrency(transfer.amountMinor, baseCurrency)}
                        </span>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs text-slate-600">{transfer.explanation}</p>
                        <Badge variant="outline" className="bg-white text-[10px] text-slate-600">
                          Suggested · Not recorded
                        </Badge>
                      </div>
                    </li>
                  ))}
                </ul>
              )}

              {/* Totals & Algorithm Disclaimer */}
              <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
                <div className="flex items-center justify-between font-medium text-slate-800">
                  <span>Total Suggested Volume</span>
                  <span className="font-mono">
                    {formatMinorCurrency(simplification.totalTransferMinor, baseCurrency)}
                  </span>
                </div>
                <p className="leading-relaxed">
                  Direct debtor-creditor matching reduces unnecessary back-and-forth transfers while
                  settling 100% of current net group balances.
                </p>
              </div>

              {/* Stage 07 Settlement Action Link */}
              <div className="flex items-center justify-between gap-2 border-t border-slate-200/80 pt-3">
                <span className="text-xs text-slate-500">
                  Record or confirm repayments in Settlements
                </span>
                <Link href={`/trips/${data.tripId}/settlements`}>
                  <Button variant="outline" size="sm" className="text-xs">
                    Manage Settlements
                  </Button>
                </Link>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
