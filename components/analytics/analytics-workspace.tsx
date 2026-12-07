"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeftRight,
  BarChart3,
  Calendar,
  Download,
  Filter,
  Info,
  Receipt,
  Scale,
  ShieldCheck,
  TrendingUp,
  Users,
} from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { formatBasisPointsPercent } from "@/engines/analytics.engine";
import { formatMinorCurrency } from "@/lib/utils";
import type { TripAnalyticsWorkspaceData } from "@/services/analytics.service";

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

export function AnalyticsWorkspace({ data }: { data: TripAnalyticsWorkspaceData }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [includeVoidedExport, setIncludeVoidedExport] = React.useState(
    data.appliedFilters.includeVoided
  );
  const [selectedCurrency, setSelectedCurrency] = React.useState<string>(() =>
    data.ok ? (data.report.currencies[0] ?? data.baseCurrency) : data.baseCurrency
  );

  function applyFilterParam(updates: Record<string, string | null>) {
    const next = new URLSearchParams(searchParams.toString());
    for (const [k, v] of Object.entries(updates)) {
      if (!v) next.delete(k);
      else next.set(k, v);
    }
    const qs = next.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname);
  }

  if (!data.ok) {
    const { reconciliationError } = data;
    return (
      <Card className="border-red-200 bg-red-50/70">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-red-900">
            <AlertTriangle className="h-5 w-5 shrink-0 text-red-600" aria-hidden="true" />
            <span>Analytics Reconciliation Failed</span>
          </CardTitle>
          <CardDescription className="text-red-800">
            TripSplit blocked analytics generation because underlying financial records failed
            integrity or reconciliation validation.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm text-red-950">
          <div className="rounded-lg border border-red-200 bg-white p-3.5">
            <p className="font-mono text-xs font-semibold text-red-700">
              {reconciliationError.code}
            </p>
            <p className="mt-1 text-slate-800">{reconciliationError.message}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href={`/trips/${data.tripId}/expenses`}>
              <Button variant="outline" size="sm" className="gap-1.5">
                <Receipt className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Inspect Trip Expenses</span>
              </Button>
            </Link>
            <Link href={`/trips/${data.tripId}/balances`}>
              <Button variant="outline" size="sm" className="gap-1.5">
                <Scale className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Inspect Balances</span>
              </Button>
            </Link>
          </div>
        </CardContent>
      </Card>
    );
  }

  const memberNames = new Map(data.members.map((m) => [m.userId, m.fullName]));
  const activeCurrency =
    selectedCurrency && data.report.reportsByCurrency[selectedCurrency]
      ? selectedCurrency
      : (data.report.currencies[0] ?? data.baseCurrency);
  const currencyReport = data.report.reportsByCurrency[activeCurrency]!;

  const exportParams = new URLSearchParams();
  if (data.appliedFilters.fromDate) exportParams.set("fromDate", data.appliedFilters.fromDate);
  if (data.appliedFilters.toDate) exportParams.set("toDate", data.appliedFilters.toDate);
  if (includeVoidedExport) exportParams.set("includeVoided", "true");
  const exportHref = `/api/trips/${data.tripId}/analytics/export${
    exportParams.toString() ? `?${exportParams.toString()}` : ""
  }`;

  const granularity = data.appliedFilters.granularity;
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

  const highestCat = currencyReport.comparisons.highestCategory;
  const highestPayer = currencyReport.comparisons.highestPayer;
  const highestDay = currencyReport.comparisons.highestSpendingDay;
  const lowestDay = currencyReport.comparisons.lowestActiveSpendingDay;

  return (
    <div className="space-y-6">
      {/* Top Action & Reconciliation Bar */}
      <div className="flex flex-col justify-between gap-3 rounded-xl border border-emerald-200/90 bg-emerald-50/60 px-4 py-3.5 lg:flex-row lg:items-center">
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" aria-hidden="true" />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-semibold text-emerald-950">Analytics Reconciled</p>
              <Badge variant="success">Timezone: {data.timeZone}</Badge>
              <Badge variant="outline" className="bg-white font-mono text-slate-700">
                {activeCurrency}
              </Badge>
              {data.report.isMultiCurrency ? (
                <Badge variant="violet">Multi-currency isolated</Badge>
              ) : null}
            </div>
            <p className="mt-0.5 text-xs text-emerald-900">
              All category, member, and daily totals reconcile cleanly with active expense records.
              Confirmed settlements stay separated from expenditure.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-700">
            <input
              type="checkbox"
              checked={includeVoidedExport}
              onChange={(e) => setIncludeVoidedExport(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300"
            />
            <span>Include voided rows in CSV</span>
          </label>
          <a href={exportHref} download>
            <Button size="sm" className="gap-1.5">
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Export CSV Report</span>
            </Button>
          </a>
        </div>
      </div>

      {/* Multi-currency selector when dataset spans > 1 currency (never adds across currencies) */}
      {data.report.currencies.length > 1 ? (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-violet-200 bg-violet-50/60 px-4 py-3 text-xs text-violet-950">
          <span className="font-semibold">Currency ledger view (no FX conversion applied):</span>
          {data.report.currencies.map((cur) => (
            <Button
              key={cur}
              type="button"
              size="sm"
              variant={cur === activeCurrency ? "default" : "outline"}
              onClick={() => setSelectedCurrency(cur)}
              className="h-7 font-mono text-xs"
            >
              {cur}
            </Button>
          ))}
        </div>
      ) : null}

      {/* Date Range & Granularity Controls */}
      <Card>
        <CardContent className="p-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div>
              <label
                htmlFor="analytics-from-date"
                className="mb-1 block text-[11px] font-semibold text-slate-600"
              >
                From Date (UTC)
              </label>
              <Input
                id="analytics-from-date"
                type="date"
                value={data.appliedFilters.fromDate ?? ""}
                onChange={(e) => applyFilterParam({ fromDate: e.target.value || null })}
                className="h-9 text-xs"
              />
            </div>
            <div>
              <label
                htmlFor="analytics-to-date"
                className="mb-1 block text-[11px] font-semibold text-slate-600"
              >
                To Date (UTC)
              </label>
              <Input
                id="analytics-to-date"
                type="date"
                value={data.appliedFilters.toDate ?? ""}
                onChange={(e) => applyFilterParam({ toDate: e.target.value || null })}
                className="h-9 text-xs"
              />
            </div>
            <div>
              <label
                htmlFor="analytics-granularity"
                className="mb-1 block text-[11px] font-semibold text-slate-600"
              >
                Trend Granularity
              </label>
              <select
                id="analytics-granularity"
                value={granularity}
                onChange={(e) => applyFilterParam({ granularity: e.target.value })}
                className="flex h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-900"
              >
                <option value="daily">Daily breakdown (UTC)</option>
                <option value="weekly">Weekly aggregation (Mon–Sun UTC)</option>
              </select>
            </div>
            <div className="flex items-end sm:col-span-2">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                <Calendar className="h-4 w-4 text-slate-400" aria-hidden="true" />
                <span>
                  Window:{" "}
                  <strong className="text-slate-900">
                    {currencyReport.reportingPeriod.fromDate}
                  </strong>{" "}
                  to{" "}
                  <strong className="text-slate-900">
                    {currencyReport.reportingPeriod.toDate}
                  </strong>{" "}
                  ({currencyReport.reportingPeriod.dayCount} days)
                </span>
                {data.appliedFilters.fromDate || data.appliedFilters.toDate ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => applyFilterParam({ fromDate: null, toDate: null })}
                    className="h-7 gap-1 px-2 text-xs"
                  >
                    <Filter className="h-3 w-3" aria-hidden="true" />
                    <span>Clear dates</span>
                  </Button>
                ) : null}
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Section A: Analytics Overview KPIs */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-1.5">
            <CardDescription>Total Expenditure</CardDescription>
            <CardTitle className="font-mono text-2xl text-slate-900">
              {formatMinorCurrency(currencyReport.overview.totalExpenditureMinor, activeCurrency)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-slate-500">
            {currencyReport.overview.activeExpenseCount} active{" "}
            {currencyReport.overview.activeExpenseCount === 1 ? "expense" : "expenses"} ·{" "}
            {currencyReport.overview.excludedVoidedCount} voided excluded
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-1.5">
            <CardDescription>Average per Expense</CardDescription>
            <CardTitle className="font-mono text-2xl text-slate-900">
              {formatMinorCurrency(currencyReport.overview.averageExpenseMinor, activeCurrency)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-slate-500">
            Denominator: {currencyReport.overview.activeExpenseCount} active{" "}
            {currencyReport.overview.activeExpenseCount === 1 ? "expense" : "expenses"}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-1.5">
            <CardDescription>Daily Average Spend</CardDescription>
            <CardTitle className="font-mono text-2xl text-slate-900">
              {formatMinorCurrency(currencyReport.overview.dailyAverageMinor, activeCurrency)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-slate-500">
            Denominator: {currencyReport.reportingPeriod.dayCount} days (
            {currencyReport.reportingPeriod.fromDate} → {currencyReport.reportingPeriod.toDate})
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-1.5">
            <CardDescription>Outstanding Balance (All-Trip)</CardDescription>
            <CardTitle className="font-mono text-2xl text-slate-900">
              {formatMinorCurrency(
                currencyReport.balanceSummary.totalOutstandingMinor,
                activeCurrency
              )}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-slate-500">
            Confirmed settlements:{" "}
            <span className="font-mono">
              {formatMinorCurrency(
                currencyReport.settlementSummary.confirmedTotalMinor,
                activeCurrency
              )}
            </span>{" "}
            (separate from spend)
          </CardContent>
        </Card>
      </div>

      {/* Highlights & Budget Note */}
      <div className="grid gap-3 lg:grid-cols-3">
        <Card>
          <CardContent className="p-4 text-xs">
            <p className="font-semibold text-slate-500 uppercase">Highest Spending Category</p>
            {highestCat ? (
              <div className="mt-1.5">
                <p className="text-sm font-semibold text-slate-900">{highestCat.label}</p>
                <p className="mt-0.5 font-mono text-slate-700">
                  {formatMinorCurrency(highestCat.amountMinor, activeCurrency)} (
                  {formatBasisPointsPercent(highestCat.shareBasisPoints)})
                </p>
              </div>
            ) : (
              <p className="mt-1.5 text-slate-500">No active expenses in this range.</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4 text-xs">
            <p className="font-semibold text-slate-500 uppercase">Highest Spending Member (Paid)</p>
            {highestPayer ? (
              <div className="mt-1.5">
                <p className="text-sm font-semibold text-slate-900">
                  {memberNames.get(highestPayer.userId) ?? "Trip Member"}
                </p>
                <p className="mt-0.5 font-mono text-slate-700">
                  Paid {formatMinorCurrency(highestPayer.paidMinor, activeCurrency)} across{" "}
                  {highestPayer.paidExpenseCount}{" "}
                  {highestPayer.paidExpenseCount === 1 ? "expense" : "expenses"}
                </p>
              </div>
            ) : (
              <p className="mt-1.5 text-slate-500">No payments recorded in this range.</p>
            )}
          </CardContent>
        </Card>

        <Card className="border-slate-200 bg-slate-50/70">
          <CardContent className="flex items-start gap-2.5 p-4 text-xs text-slate-700">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
            <div>
              <p className="font-semibold text-slate-900">Trip Budget Tracking</p>
              <p className="mt-1 leading-relaxed text-slate-600">
                Per-trip budget limits are not part of the current schema (`trips` stores trip dates
                and base currency only). Planned as a post-MVP enhancement rather than displaying
                synthetic budget caps.
              </p>
            </div>
          </CardContent>
        </Card>
      </div>

      {!currencyReport.overview.hasActiveExpenses ? (
        <EmptyState
          icon={<BarChart3 className="h-6 w-6" aria-hidden="true" />}
          title="No active expenses in this reporting window"
          description="Record trip expenses or adjust the UTC date filter above to inspect category, member, and daily breakdowns."
          action={
            <Link href={`/trips/${data.tripId}/expenses`}>
              <Button size="sm" className="gap-1.5">
                <Receipt className="h-4 w-4" aria-hidden="true" />
                <span>Go to Expenses</span>
              </Button>
            </Link>
          }
        />
      ) : (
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
                Uses persisted split allocations respecting historical membership eligibility. Left
                and rejoined members keep their exact historical splits without duplication.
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
                          {mem.netContributionMinor > 0
                            ? "+"
                            : mem.netContributionMinor < 0
                              ? "-"
                              : ""}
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
                <span>
                  Spending Over Time ({granularity === "weekly" ? "Weekly" : "Daily"} · UTC)
                </span>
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
      )}

      {/* Section G: Separate Settlement & Balance Summary */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <ArrowLeftRight className="h-4 w-4 text-slate-600" aria-hidden="true" />
                <span>Settlement & Balance Summary (Separate Ledger)</span>
              </CardTitle>
              <CardDescription>
                Settlements update net balances once confirmed by the receiver and never inflate
                trip expenditure totals.
              </CardDescription>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link href={`/trips/${data.tripId}/balances`}>
                <Button variant="outline" size="sm" className="text-xs">
                  Balances
                </Button>
              </Link>
              <Link href={`/trips/${data.tripId}/settlements`}>
                <Button variant="outline" size="sm" className="text-xs">
                  Settlements
                </Button>
              </Link>
            </div>
          </div>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3 text-xs">
            <p className="font-semibold text-emerald-900">Confirmed Settlements</p>
            <p className="mt-1 font-mono text-base font-bold text-emerald-950">
              {formatMinorCurrency(
                currencyReport.settlementSummary.confirmedTotalMinor,
                activeCurrency
              )}
            </p>
            <p className="text-emerald-800">
              {currencyReport.settlementSummary.confirmedCount} record(s) applied
            </p>
          </div>

          <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-3 text-xs">
            <p className="font-semibold text-amber-900">Pending (Recorded)</p>
            <p className="mt-1 font-mono text-base font-bold text-amber-950">
              {formatMinorCurrency(
                currencyReport.settlementSummary.recordedTotalMinor,
                activeCurrency
              )}
            </p>
            <p className="text-amber-800">
              {currencyReport.settlementSummary.recordedCount} awaiting confirmation
            </p>
          </div>

          <div className="rounded-lg border border-red-200 bg-red-50/60 p-3 text-xs">
            <p className="font-semibold text-red-900">Disputed</p>
            <p className="mt-1 font-mono text-base font-bold text-red-950">
              {formatMinorCurrency(
                currencyReport.settlementSummary.disputedTotalMinor,
                activeCurrency
              )}
            </p>
            <p className="text-red-800">
              {currencyReport.settlementSummary.disputedCount} excluded from balances
            </p>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
            <p className="font-semibold text-slate-800">Cancelled</p>
            <p className="mt-1 font-mono text-base font-bold text-slate-900">
              {formatMinorCurrency(
                currencyReport.settlementSummary.cancelledTotalMinor,
                activeCurrency
              )}
            </p>
            <p className="text-slate-600">
              {currencyReport.settlementSummary.cancelledCount} voided before confirmation
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
