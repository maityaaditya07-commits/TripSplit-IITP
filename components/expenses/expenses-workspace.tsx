"use client";

import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Ban,
  Calendar,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Filter,
  Loader2,
  Pencil,
  Plus,
  Receipt,
  Search,
  ShieldAlert,
  Smartphone,
  UserCheck,
} from "lucide-react";
import {
  createExpenseAction,
  voidExpenseAction,
} from "@/app/(dashboard)/trips/[tripId]/expenses/actions";
import { ExpenseCategoryBadge } from "@/components/expenses/expense-category-badge";
import { ExpenseFormDialog } from "@/components/expenses/expense-form-dialog";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { EmptyState } from "@/components/shared/empty-state";
import { useToast } from "@/components/shared/toast-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { isUserEligibleInPeriods } from "@/engines/membership-eligibility";
import { parseMajorAmountToMinor } from "@/engines/money";
import { EXPENSE_CATEGORIES } from "@/lib/constants/trip";
import { cn, formatMinorCurrency } from "@/lib/utils";
import type { ExpenseListItem, TripExpensesWorkspaceData } from "@/services/expenses.service";
import type { ExpenseCategory } from "@/types";

function formatExpenseTimestamp(iso: string): string {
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

function subscribeUpiStorage(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener("tripsplit:upi-updated", callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener("tripsplit:upi-updated", callback);
  };
}

function getStoredUpiId(): string {
  try {
    return window.localStorage.getItem("tripsplit:my-upi-id") ?? "";
  } catch {
    return "";
  }
}

export function ExpensesWorkspace({ data }: { data: TripExpensesWorkspaceData }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { pushToast } = useToast();

  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [editingExpense, setEditingExpense] = React.useState<ExpenseListItem | null>(null);
  const [expandedIds, setExpandedIds] = React.useState<Record<string, boolean>>({});
  const [voidTarget, setVoidTarget] = React.useState<ExpenseListItem | null>(null);
  const [voiding, setVoiding] = React.useState(false);

  const [searchText, setSearchText] = React.useState(searchParams.get("search") ?? "");
  const myUpiId = React.useSyncExternalStore(subscribeUpiStorage, getStoredUpiId, () => "");
  const [upiPayee, setUpiPayee] = React.useState("");
  const [upiAmount, setUpiAmount] = React.useState("");
  const [upiTitle, setUpiTitle] = React.useState("");
  const [upiCategory, setUpiCategory] = React.useState<ExpenseCategory>("other");
  const [loggingUpi, setLoggingUpi] = React.useState(false);

  function handleSaveMyUpi(nextValue: string) {
    try {
      if (nextValue.trim()) {
        window.localStorage.setItem("tripsplit:my-upi-id", nextValue);
      } else {
        window.localStorage.removeItem("tripsplit:my-upi-id");
      }
      window.dispatchEvent(new Event("tripsplit:upi-updated"));
    } catch {
      // Ignore storage errors in restricted contexts.
    }
  }

  async function handleQuickUpiSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!data.canCreateExpense || loggingUpi) return;

    const trimmedPayee = upiPayee.trim();
    const trimmedTitle = upiTitle.trim() || (trimmedPayee ? `UPI to ${trimmedPayee}` : "");
    if (!trimmedPayee || !trimmedTitle) {
      pushToast("error", "Enter the receiver's UPI ID and a short title.");
      return;
    }

    const parsed = parseMajorAmountToMinor(upiAmount, data.baseCurrency);
    if (!parsed.ok || parsed.amountMinor <= 0) {
      pushToast("error", parsed.ok ? "Enter an amount greater than zero." : parsed.error);
      return;
    }

    const nowIso = new Date().toISOString();
    const eligibleIds = data.members
      .filter((m) => isUserEligibleInPeriods(m.periods, data.tripId, m.userId, nowIso))
      .map((m) => m.userId);
    const participantIds = eligibleIds.length > 0 ? eligibleIds : [data.currentUserId];

    setLoggingUpi(true);
    try {
      const res = await createExpenseAction({
        tripId: data.tripId,
        title: trimmedTitle.slice(0, 160),
        description: myUpiId.trim()
          ? `Paid via UPI (${myUpiId.trim()} → ${trimmedPayee})`
          : `Paid via UPI to ${trimmedPayee}`,
        category: upiCategory,
        amountMinor: parsed.amountMinor,
        currency: data.baseCurrency,
        paidBy: data.currentUserId,
        expenseDate: nowIso,
        splitType: "equal",
        isFixedCost: false,
        notes: `[UPI: ${trimmedPayee}]`,
        participantIds,
      });
      pushToast(res.ok ? "success" : "error", res.message);
      if (res.ok) {
        setUpiPayee("");
        setUpiAmount("");
        setUpiTitle("");
        router.refresh();
      }
    } finally {
      setLoggingUpi(false);
    }
  }

  function applyFilterParam(updates: Record<string, string | null>) {
    const next = new URLSearchParams(searchParams.toString());
    for (const [k, v] of Object.entries(updates)) {
      if (!v) {
        next.delete(k);
      } else {
        next.set(k, v);
      }
    }
    if (!("page" in updates)) {
      next.delete("page");
    }
    const qs = next.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname);
  }

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    applyFilterParam({ search: searchText.trim() || null });
  }

  async function handleConfirmVoid() {
    if (!voidTarget || voiding) return;
    setVoiding(true);
    try {
      const res = await voidExpenseAction({
        tripId: data.tripId,
        expenseId: voidTarget.id,
        expectedVersion: voidTarget.version,
      });
      pushToast(res.ok ? "success" : "error", res.message);
      if (res.ok) {
        setVoidTarget(null);
        router.refresh();
      }
    } finally {
      setVoiding(false);
    }
  }

  const totalPages = Math.max(1, Math.ceil(data.filteredTotalCount / data.pageSize));
  const hasActiveFilters = Boolean(
    searchParams.get("search") ||
    searchParams.get("category") ||
    searchParams.get("paidBy") ||
    searchParams.get("participantId") ||
    searchParams.get("fromDate") ||
    searchParams.get("toDate") ||
    searchParams.get("includeVoided")
  );

  return (
    <div className="space-y-6">
      {/* Top Summary Metrics */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Recorded Expenses</CardDescription>
            <CardTitle className="font-mono text-2xl tabular-nums">
              {formatMinorCurrency(data.totalActiveMinor, data.baseCurrency)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-slate-500">
            Active expenses in {data.baseCurrency}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Active Expense Count</CardDescription>
            <CardTitle className="font-mono text-2xl tabular-nums">
              {data.activeExpenseCount}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-slate-500">
            Voided items remain preserved in audit logs
          </CardContent>
        </Card>

        <Card className="flex flex-col justify-between">
          <CardHeader className="pb-2">
            <CardDescription>Record Shared Cost</CardDescription>
            <CardTitle className="text-base">Equal or Exact Splits</CardTitle>
          </CardHeader>
          <CardContent>
            {data.canCreateExpense ? (
              <Button
                type="button"
                size="sm"
                className="w-full gap-1.5"
                onClick={() => {
                  setEditingExpense(null);
                  setDialogOpen(true);
                }}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Add Expense</span>
              </Button>
            ) : (
              <p className="text-xs text-slate-500">Read-only trip status</p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Quick UPI Tracker */}
      {data.canCreateExpense ? (
        <Card>
          <CardHeader className="pb-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <CardTitle className="inline-flex items-center gap-2 text-sm">
                  <Smartphone className="h-4 w-4 text-blue-600" aria-hidden="true" />
                  <span>UPI Payment Tracker</span>
                </CardTitle>
                <CardDescription className="text-xs">
                  Save your UPI ID and log any UPI payment made during the trip directly into
                  Expenses &amp; Analytics.
                </CardDescription>
              </div>
              <div className="flex items-center gap-2">
                <label htmlFor="my-upi-id" className="text-xs font-medium text-slate-600">
                  My UPI ID:
                </label>
                <Input
                  id="my-upi-id"
                  placeholder="yourname@okaxis"
                  value={myUpiId}
                  onChange={(e) => handleSaveMyUpi(e.target.value)}
                  className="h-8 w-44 font-mono text-xs"
                />
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleQuickUpiSubmit} className="grid gap-2.5 sm:grid-cols-12">
              <Input
                placeholder="Receiver UPI ID (e.g. friend@ybl)"
                aria-label="Receiver UPI ID"
                value={upiPayee}
                onChange={(e) => setUpiPayee(e.target.value)}
                disabled={loggingUpi}
                className="h-9 font-mono text-xs sm:col-span-3"
                required
              />
              <Input
                type="text"
                inputMode="decimal"
                placeholder={`Amount (${data.baseCurrency})`}
                aria-label="UPI amount"
                value={upiAmount}
                onChange={(e) => setUpiAmount(e.target.value)}
                disabled={loggingUpi}
                className="h-9 font-mono text-xs sm:col-span-2"
                required
              />
              <Input
                placeholder="For (e.g. Cab, Hotel, Dinner)"
                aria-label="UPI payment title"
                value={upiTitle}
                onChange={(e) => setUpiTitle(e.target.value)}
                disabled={loggingUpi}
                className="h-9 text-xs sm:col-span-3"
              />
              <select
                aria-label="UPI expense category"
                value={upiCategory}
                onChange={(e) => setUpiCategory(e.target.value as ExpenseCategory)}
                disabled={loggingUpi}
                className="flex h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-800 sm:col-span-2"
              >
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
              <div className="flex items-center gap-1.5 sm:col-span-2">
                <Button
                  type="submit"
                  size="sm"
                  disabled={loggingUpi}
                  className="h-9 flex-1 text-xs"
                >
                  {loggingUpi ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <span>Log UPI</span>
                  )}
                </Button>
                {upiPayee.includes("@") && Number(upiAmount) > 0 ? (
                  <a
                    href={`upi://pay?pa=${encodeURIComponent(upiPayee.trim())}&pn=${encodeURIComponent(upiTitle.trim() || "TripSplit")}&am=${encodeURIComponent(upiAmount.trim())}&cu=${encodeURIComponent(data.baseCurrency)}&tn=${encodeURIComponent(upiTitle.trim() || "TripSplit")}`}
                    title="Open in UPI App"
                    aria-label="Open in UPI App"
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-blue-600 hover:bg-slate-50"
                  >
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                ) : null}
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {/* Filter & Search Bar */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="inline-flex items-center gap-2 text-sm">
            <Filter className="h-4 w-4 text-blue-600" aria-hidden="true" />
            <span>Filter Expenses</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <form onSubmit={handleSearchSubmit} className="flex flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-slate-400"
                aria-hidden="true"
              />
              <Input
                placeholder="Search by expense title or description..."
                aria-label="Search expenses"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                className="pl-9 text-xs sm:text-sm"
              />
            </div>
            <Button type="submit" variant="outline" size="sm" className="h-10 shrink-0">
              Search
            </Button>
          </form>

          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
            <select
              aria-label="Filter by category"
              value={searchParams.get("category") ?? ""}
              onChange={(e) => applyFilterParam({ category: e.target.value || null })}
              className="flex h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-800"
            >
              <option value="">All Categories</option>
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by payer"
              value={searchParams.get("paidBy") ?? ""}
              onChange={(e) => applyFilterParam({ paidBy: e.target.value || null })}
              className="flex h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-800"
            >
              <option value="">All Payers</option>
              {data.members.map((m) => (
                <option key={m.userId} value={m.userId}>
                  Paid by {m.fullName}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by participant"
              value={searchParams.get("participantId") ?? ""}
              onChange={(e) => applyFilterParam({ participantId: e.target.value || null })}
              className="flex h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-800"
            >
              <option value="">All Participants</option>
              {data.members.map((m) => (
                <option key={m.userId} value={m.userId}>
                  Includes {m.fullName}
                </option>
              ))}
            </select>

            <Input
              type="date"
              aria-label="From date"
              value={searchParams.get("fromDate") ?? ""}
              onChange={(e) => applyFilterParam({ fromDate: e.target.value || null })}
              className="h-9 text-xs"
            />

            <Input
              type="date"
              aria-label="To date"
              value={searchParams.get("toDate") ?? ""}
              onChange={(e) => applyFilterParam({ toDate: e.target.value || null })}
              className="h-9 text-xs"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
            <label className="inline-flex cursor-pointer items-center gap-2 text-slate-600">
              <input
                type="checkbox"
                checked={searchParams.get("includeVoided") === "true"}
                onChange={(e) =>
                  applyFilterParam({ includeVoided: e.target.checked ? "true" : null })
                }
                className="h-3.5 w-3.5 rounded border-slate-300 accent-blue-600"
              />
              <span>Include voided expenses</span>
            </label>

            {hasActiveFilters ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 text-xs text-blue-600"
                onClick={() => {
                  setSearchText("");
                  router.push(pathname);
                }}
              >
                Clear filters
              </Button>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {/* Expense List */}
      {data.expenses.length === 0 ? (
        <EmptyState
          icon={<Receipt className="h-6 w-6" aria-hidden="true" />}
          title={hasActiveFilters ? "No matching expenses found" : "No expenses recorded yet"}
          description={
            hasActiveFilters
              ? "Try adjusting your search or date filters."
              : "Log your first shared trip expense—hotel booking, train tickets, or group meals—for exact, fair splitting."
          }
          action={
            data.canCreateExpense && !hasActiveFilters ? (
              <Button
                type="button"
                onClick={() => {
                  setEditingExpense(null);
                  setDialogOpen(true);
                }}
              >
                Add First Expense
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-3">
          {data.expenses.map((expense) => {
            const expanded = Boolean(expandedIds[expense.id]);
            const canModify =
              data.canCreateExpense &&
              expense.status === "active" &&
              (data.currentUserRole === "admin" || expense.createdBy === data.currentUserId);

            return (
              <Card
                key={expense.id}
                className={cn(
                  "overflow-hidden transition-colors",
                  expense.status === "voided" ? "bg-slate-50/70 opacity-75" : "bg-white"
                )}
              >
                <div className="p-4 sm:p-5">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <ExpenseCategoryBadge category={expense.category} />
                        <Badge variant="outline" className="capitalize">
                          {expense.splitType} split
                        </Badge>
                        {expense.isFixedCost ? <Badge variant="secondary">Fixed Cost</Badge> : null}
                        {expense.status === "voided" ? (
                          <Badge variant="destructive">Voided</Badge>
                        ) : null}
                        {expense.eligibilityOverrideReason ? (
                          <Badge variant="violet" className="gap-1">
                            <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                            <span>Admin Override</span>
                          </Badge>
                        ) : null}
                      </div>

                      <h3
                        className={cn(
                          "text-base font-semibold text-slate-900",
                          expense.status === "voided" ? "text-slate-500 line-through" : ""
                        )}
                      >
                        {expense.title}
                      </h3>

                      {expense.description ? (
                        <p className="text-xs text-slate-600">{expense.description}</p>
                      ) : null}

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                        <span className="inline-flex items-center gap-1">
                          <UserCheck className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                          <span>
                            Paid by{" "}
                            <strong className="font-medium text-slate-800">
                              {expense.paidByName}
                            </strong>
                          </span>
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                          <span>{formatExpenseTimestamp(expense.expenseDate)}</span>
                        </span>
                        <span>
                          Split across {expense.splits.length}{" "}
                          {expense.splits.length === 1 ? "member" : "members"}
                        </span>
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-row items-center justify-between gap-3 sm:flex-col sm:items-end">
                      <span className="font-mono text-lg font-bold text-slate-900 tabular-nums sm:text-xl">
                        {formatMinorCurrency(expense.amountMinor, expense.currency)}
                      </span>

                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-8 gap-1 px-2 text-xs"
                          onClick={() =>
                            setExpandedIds((prev) => ({ ...prev, [expense.id]: !prev[expense.id] }))
                          }
                        >
                          <span>{expanded ? "Hide Splits" : "Splits"}</span>
                          {expanded ? (
                            <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                        </Button>

                        {canModify ? (
                          <>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="h-8 w-8"
                              aria-label={`Edit ${expense.title}`}
                              onClick={() => {
                                setEditingExpense(expense);
                                setDialogOpen(true);
                              }}
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            </Button>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="h-8 w-8 text-red-600 hover:bg-red-50 hover:text-red-700"
                              aria-label={`Void ${expense.title}`}
                              onClick={() => setVoidTarget(expense)}
                            >
                              <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                            </Button>
                          </>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  {expanded ? (
                    <div className="mt-4 space-y-2 border-t border-slate-100 pt-3">
                      {expense.notes ? (
                        <p className="text-xs text-slate-600">
                          <span className="font-medium text-slate-700">Note:</span> {expense.notes}
                        </p>
                      ) : null}
                      {expense.eligibilityOverrideReason ? (
                        <p className="rounded-lg border border-violet-200 bg-violet-50 px-3 py-1.5 text-xs text-violet-900">
                          <span className="font-semibold">Override Reason:</span>{" "}
                          {expense.eligibilityOverrideReason}
                        </p>
                      ) : null}
                      <div className="grid gap-2 sm:grid-cols-2">
                        {expense.splits.map((split) => (
                          <div
                            key={split.id}
                            className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 text-xs"
                          >
                            <span className="truncate font-medium text-slate-800">
                              {split.fullName}
                              {split.userId === expense.paidBy ? (
                                <span className="ml-1 text-[10px] font-normal text-blue-600">
                                  (Paid full amount)
                                </span>
                              ) : null}
                            </span>
                            <span className="font-mono font-semibold text-slate-900 tabular-nums">
                              {formatMinorCurrency(split.shareMinor, expense.currency)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>
              </Card>
            );
          })}

          {totalPages > 1 ? (
            <div className="flex items-center justify-between pt-2 text-xs text-slate-600">
              <span>
                Page {data.page} of {totalPages} ({data.filteredTotalCount} matching)
              </span>
              <div className="flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={data.page <= 1}
                  onClick={() => applyFilterParam({ page: String(data.page - 1) })}
                >
                  Previous
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={data.page >= totalPages}
                  onClick={() => applyFilterParam({ page: String(data.page + 1) })}
                >
                  Next
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      )}

      <ExpenseFormDialog
        key={`${editingExpense?.id ?? "new"}-${dialogOpen ? "open" : "closed"}`}
        open={dialogOpen}
        tripId={data.tripId}
        baseCurrency={data.baseCurrency}
        currentUserId={data.currentUserId}
        currentUserRole={data.currentUserRole}
        members={data.members}
        editingExpense={editingExpense}
        onSuccess={() => router.refresh()}
        onClose={() => setDialogOpen(false)}
      />

      <ConfirmDialog
        open={voidTarget !== null}
        title={voidTarget ? `Void "${voidTarget.title}"?` : "Void expense?"}
        description="Voiding removes this expense from active trip totals while preserving its historical record and splits in the audit trail."
        confirmLabel="Void Expense"
        busy={voiding}
        onConfirm={handleConfirmVoid}
        onClose={() => setVoidTarget(null)}
      />
    </div>
  );
}
