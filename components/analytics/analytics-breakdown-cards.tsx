"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { AlertTriangle, BarChart3, TrendingUp, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { formatBasisPointsPercent } from "@/engines/analytics.engine";
import { formatMinorCurrency } from "@/lib/utils";
import type { TripAnalyticsWorkspaceData } from "@/services/analytics.service";

type CurrencyAnalyticsReport = Extract<
  TripAnalyticsWorkspaceData,
  { ok: true }
>["report"]["reportsByCurrency"][string];

const DynamicCategoryChart = dynamic(
  () => import("@/components/analytics/analytics-charts").then((m) => m.CategoryBreakdownChart),
  { ssr: false, loading: () => <Skeleton className="h-[280px] w-full rounded-xl" /> }
);

const DynamicMemberChart = dynamic(
  () => import("@/components/analytics/analytics-charts").then((m) => m.MemberComparisonChart),
  { ssr: false, loading: () => <Skeleton className="h-[280px] w-full rounded-xl" /> }
);

const DynamicTrendChart = dynamic(
  () => import("@/components/analytics/analytics-charts").then((m) => m.SpendingTrendChart),
  { ssr: false, loading: () => <Skeleton className="h-[280px] w-full rounded-xl" /> }
);

class ChartErrorBoundary extends React.Component<
  { children: React.ReactNode; label: string },
  { hasError: boolean }
> {
  constructor(props: { children: React.ReactNode; label: string }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="flex h-[220px] flex-col items-center justify-center rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-center text-xs text-slate-700"
        >
          <AlertTriangle className="mb-2 h-5 w-5 text-amber-600" aria-hidden="true" />
          <p className="font-semibold text-slate-900">{this.props.label} could not render</p>
          <p className="mt-1">All reconciled figures remain available in the table below.</p>
        </div>
      );
    }
    return this.props.children;
  }
}

export function AnalyticsBreakdownCards({
  activeCurrency,
  currencyReport,
  memberNames,
  granularity,
}: {
  activeCurrency: string;
  currencyReport: CurrencyAnalyticsReport;
  memberNames: Map<string, string>;
  granularity: "daily" | "weekly";
}) {
  const trendSeries =
    granularity === "weekly" ? currencyReport.weeklyTrend : currencyReport.dailyTrend;

  const categoryChartData = currencyReport.categoryBreakdown
    .filter((c) => c.amountMinor > 0 || !c.isLegacy)
    .map((c) => ({
      name: c.isLegacy ? `${c.category} (Legacy)` : c.label,
      amountMinor: c.amountMinor,
      expenseCount: c.expenseCount,
    }));

  const memberChartData = currencyReport.memberSpending.map((m) => ({
    name: (memberNames.get(m.userId) ?? "Member").split(" ")[0] ?? "Member",
    paidMinor: m.paidMinor,
    assignedShareMinor: m.assignedShareMinor,
  }));

  const highestDay = currencyReport.comparisons.highestSpendingDay;
  const lowestDay = currencyReport.comparisons.lowestActiveSpendingDay;

  return (
    <>
      {/* Section B: Spending by Category */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <BarChart3 className="h-4 w-4 text-[var(--brand-blue)]" aria-hidden="true" />
            <span>Spending by Category</span>
          </CardTitle>
          <CardDescription>
            Persisted categories for active expenses; legacy categories (`stay`, `other`) are
            preserved transparently.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-6 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-6">
            <ChartErrorBoundary label="Category Breakdown Chart">
              <DynamicCategoryChart data={categoryChartData} currency={activeCurrency} />
            </ChartErrorBoundary>
          </div>
          <div className="min-w-0 overflow-x-auto lg:col-span-6">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-3 font-semibold">Category</th>
                  <th className="py-2 pr-3 text-right font-semibold">Expenses</th>
                  <th className="py-2 pr-3 text-right font-semibold">Amount</th>
                  <th className="py-2 text-right font-semibold">Share</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {currencyReport.categoryBreakdown.map((cat) => (
                  <tr key={cat.category}>
                    <td className="py-2 pr-3 font-medium text-slate-900">
                      {cat.label}
                      {cat.isLegacy ? (
                        <Badge variant="outline" className="ml-1.5 text-[10px]">
                          legacy
                        </Badge>
                      ) : null}
                    </td>
                    <td className="py-2 pr-3 text-right font-mono text-slate-600">
                      {cat.expenseCount}
                    </td>
                    <td className="py-2 pr-3 text-right font-mono font-semibold text-slate-900">
                      {formatMinorCurrency(cat.amountMinor, activeCurrency)}
                    </td>
                    <td className="py-2 text-right font-mono text-slate-600">
                      {formatBasisPointsPercent(cat.shareBasisPoints)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Section C: Spending by Member */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Users className="h-4 w-4 text-slate-600" aria-hidden="true" />
            <span>Spending by Member (Paid vs. Assigned Shares)</span>
          </CardTitle>
          <CardDescription>
            Uses persisted split allocations respecting historical membership eligibility. Left and
            rejoined members keep their exact historical splits without duplication.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <ChartErrorBoundary label="Member Comparison Chart">
            <DynamicMemberChart data={memberChartData} currency={activeCurrency} />
          </ChartErrorBoundary>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-3 font-semibold">Member</th>
                  <th className="py-2 pr-3 text-right font-semibold">Paid</th>
                  <th className="py-2 pr-3 text-right font-semibold">Assigned Share</th>
                  <th className="py-2 pr-3 text-right font-semibold">Net Contribution</th>
                  <th className="py-2 text-right font-semibold">Share of Total Spend</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {currencyReport.memberSpending.map((mem) => (
                  <tr key={mem.userId}>
                    <td className="py-2 pr-3 font-medium text-slate-900">
                      {memberNames.get(mem.userId) ?? "Trip Member"}
                      {mem.membershipStatus === "left" ? (
                        <Badge variant="outline" className="ml-1.5 text-[10px]">
                          Left trip
                        </Badge>
                      ) : null}
                      {mem.periodCount > 1 ? (
                        <Badge variant="secondary" className="ml-1.5 text-[10px]">
                          {mem.periodCount}× periods
                        </Badge>
                      ) : null}
                    </td>
                    <td className="py-2 pr-3 text-right font-mono text-slate-900">
                      {formatMinorCurrency(mem.paidMinor, activeCurrency)}
                    </td>
                    <td className="py-2 pr-3 text-right font-mono text-slate-900">
                      {formatMinorCurrency(mem.assignedShareMinor, activeCurrency)}
                    </td>
                    <td
                      className={`py-2 pr-3 text-right font-mono font-semibold ${
                        mem.netContributionMinor > 0
                          ? "text-emerald-700"
                          : mem.netContributionMinor < 0
                            ? "text-amber-800"
                            : "text-slate-600"
                      }`}
                    >
                      {mem.netContributionMinor > 0 ? "+" : mem.netContributionMinor < 0 ? "-" : ""}
                      {formatMinorCurrency(Math.abs(mem.netContributionMinor), activeCurrency)}
                    </td>
                    <td className="py-2 text-right font-mono text-slate-600">
                      {formatBasisPointsPercent(mem.assignedShareBasisPoints)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Section D & E: Spending Over Time & Comparisons */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <TrendingUp className="h-4 w-4 text-violet-700" aria-hidden="true" />
            <span>Spending Over Time ({granularity === "weekly" ? "Weekly" : "Daily"} · UTC)</span>
          </CardTitle>
          <CardDescription>
            {highestDay ? (
              <>
                Highest day: <span className="font-mono">{highestDay.bucketKey}</span> (
                <span className="font-mono font-medium">
                  {formatMinorCurrency(highestDay.amountMinor, activeCurrency)}
                </span>
                )
                {lowestDay && lowestDay.bucketKey !== highestDay.bucketKey ? (
                  <>
                    {" · "}Lowest active day:{" "}
                    <span className="font-mono">{lowestDay.bucketKey}</span> (
                    <span className="font-mono font-medium">
                      {formatMinorCurrency(lowestDay.amountMinor, activeCurrency)}
                    </span>
                    )
                  </>
                ) : null}
              </>
            ) : (
              "Expense timeline grouped cleanly in UTC calendar days."
            )}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <ChartErrorBoundary label="Spending Over Time Chart">
            <DynamicTrendChart data={trendSeries} currency={activeCurrency} />
          </ChartErrorBoundary>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-3 font-semibold">
                    {granularity === "weekly" ? "Week Starting (UTC)" : "Date (UTC)"}
                  </th>
                  <th className="py-2 pr-3 text-right font-semibold">Expense Count</th>
                  <th className="py-2 text-right font-semibold">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {trendSeries.map((bucket) => (
                  <tr key={bucket.bucketKey}>
                    <td className="py-2 pr-3 font-mono text-slate-900">{bucket.label}</td>
                    <td className="py-2 pr-3 text-right font-mono text-slate-600">
                      {bucket.expenseCount}
                    </td>
                    <td className="py-2 text-right font-mono font-semibold text-slate-900">
                      {formatMinorCurrency(bucket.amountMinor, activeCurrency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </>
  );
}
