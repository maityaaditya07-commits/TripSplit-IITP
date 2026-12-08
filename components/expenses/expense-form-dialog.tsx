"use client";

import * as React from "react";
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Loader2,
  ShieldAlert,
  Smartphone,
  X,
} from "lucide-react";
import {
  createExpenseAction,
  updateExpenseAction,
} from "@/app/(dashboard)/trips/[tripId]/expenses/actions";
import { DialogMotion } from "@/components/motion/primitives";
import { useToast } from "@/components/shared/toast-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { calculateExpenseSplit, FinancialSplitError } from "@/engines/expense-split.engine";
import { isUserEligibleInPeriods } from "@/engines/membership-eligibility";
import { minorToEditableMajorString, parseMajorAmountToMinor } from "@/engines/money";
import { EXPENSE_CATEGORIES } from "@/lib/constants/trip";
import { formatMinorCurrency } from "@/lib/utils";
import type { ExpenseListItem, ExpenseMemberOption } from "@/services/expenses.service";
import type { ExpenseCategory, MemberRole, SplitType } from "@/types";

function toDateTimeLocalValue(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function resolveExpenseIsoTimestamp(
  initialIso: string,
  localValue: string,
  dateEdited: boolean
): string | null {
  if (!dateEdited) {
    return initialIso;
  }
  if (!localValue) return null;
  const parsed = new Date(localValue);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function getDefaultIsoTimestamp(): string {
  return new Date().toISOString();
}

function extractUpiFromNotes(rawNotes: string | null | undefined): {
  cleanNotes: string;
  upiId: string;
} {
  const raw = rawNotes ?? "";
  const match = raw.match(/\[UPI:\s*([^\]]+)\]/i);
  if (!match) {
    return { cleanNotes: raw, upiId: "" };
  }
  const cleanNotes = raw.replace(/\s*\[UPI:\s*[^\]]+\]\s*/gi, " ").trim();
  return { cleanNotes, upiId: (match[1] ?? "").trim() };
}

function mergeNotesWithUpi(cleanNotes: string, upiId: string): string {
  const trimmedNotes = cleanNotes.trim();
  const trimmedUpi = upiId.trim();
  if (!trimmedUpi) return trimmedNotes;
  const tag = `[UPI: ${trimmedUpi}]`;
  return trimmedNotes ? `${trimmedNotes} ${tag}` : tag;
}

export function ExpenseFormDialog({
  open,
  tripId,
  baseCurrency,
  currentUserId,
  currentUserRole,
  members,
  editingExpense,
  onSuccess,
  onClose,
}: {
  open: boolean;
  tripId: string;
  baseCurrency: string;
  currentUserId: string;
  currentUserRole: MemberRole;
  members: ReadonlyArray<ExpenseMemberOption>;
  editingExpense: ExpenseListItem | null;
  onSuccess: () => void;
  onClose: () => void;
}) {
  const { pushToast } = useToast();
  const isAdmin = currentUserRole === "admin";

  const [title, setTitle] = React.useState(editingExpense?.title ?? "");
  const [description, setDescription] = React.useState(editingExpense?.description ?? "");
  const [amountText, setAmountText] = React.useState(
    editingExpense ? minorToEditableMajorString(editingExpense.amountMinor, baseCurrency) : ""
  );
  const [category, setCategory] = React.useState<ExpenseCategory>(
    editingExpense?.category ?? "food"
  );
  const [initialExpenseIso] = React.useState(
    () => editingExpense?.expenseDate ?? getDefaultIsoTimestamp()
  );
  const [paidBy, setPaidBy] = React.useState(editingExpense?.paidBy ?? currentUserId);
  const [expenseDateLocal, setExpenseDateLocal] = React.useState(() =>
    toDateTimeLocalValue(initialExpenseIso)
  );
  const [dateEdited, setDateEdited] = React.useState(false);
  const [splitType, setSplitType] = React.useState<SplitType>(editingExpense?.splitType ?? "equal");
  const [isFixedCost, setIsFixedCost] = React.useState(editingExpense?.isFixedCost ?? false);
  const parsedInitialNotes = React.useMemo(
    () => extractUpiFromNotes(editingExpense?.notes),
    [editingExpense?.notes]
  );
  const [notes, setNotes] = React.useState(parsedInitialNotes.cleanNotes);
  const [upiId, setUpiId] = React.useState(parsedInitialNotes.upiId);
  const [overrideReason, setOverrideReason] = React.useState(
    editingExpense?.eligibilityOverrideReason ?? ""
  );

  const [selectedParticipants, setSelectedParticipants] = React.useState<string[]>(() => {
    if (editingExpense) {
      return editingExpense.splits.map((s) => s.userId);
    }
    return members
      .filter((m) => isUserEligibleInPeriods(m.periods, tripId, m.userId, initialExpenseIso))
      .map((m) => m.userId);
  });

  const [exactInputs, setExactInputs] = React.useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    if (editingExpense) {
      for (const s of editingExpense.splits) {
        map[s.userId] = minorToEditableMajorString(s.shareMinor, baseCurrency);
      }
    }
    return map;
  });

  const [overrideIds, setOverrideIds] = React.useState<string[]>(() => {
    if (!editingExpense) return [];
    return editingExpense.splits.filter((s) => s.isAdminOverride).map((s) => s.userId);
  });

  const [submitting, setSubmitting] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  React.useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !submitting) onClose();
    }
    if (open) {
      document.addEventListener("keydown", onKeyDown);
      document.body.style.overflow = "hidden";
    }
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = "";
    };
  }, [open, submitting, onClose]);

  const expenseIso = React.useMemo(
    () => resolveExpenseIsoTimestamp(initialExpenseIso, expenseDateLocal, dateEdited),
    [initialExpenseIso, expenseDateLocal, dateEdited]
  );

  const eligibilityByUser = React.useMemo(() => {
    const map = new Map<string, boolean>();
    for (const m of members) {
      map.set(
        m.userId,
        expenseIso ? isUserEligibleInPeriods(m.periods, tripId, m.userId, expenseIso) : false
      );
    }
    return map;
  }, [members, tripId, expenseIso]);

  const parsedAmount = React.useMemo(
    () => parseMajorAmountToMinor(amountText, baseCurrency),
    [amountText, baseCurrency]
  );

  // Split preview powered strictly by the shared deterministic financial engine
  const splitPreview = React.useMemo(() => {
    if (!parsedAmount.ok || parsedAmount.amountMinor <= 0) {
      return {
        valid: false,
        error: parsedAmount.ok ? "Amount must be greater than zero." : parsedAmount.error,
        allocations: [] as Array<{ userId: string; shareMinor: number }>,
        remainingMinor: 0,
      };
    }

    if (selectedParticipants.length === 0) {
      return {
        valid: false,
        error: "Select at least one participant.",
        allocations: [],
        remainingMinor: parsedAmount.amountMinor,
      };
    }

    if (splitType === "equal") {
      try {
        const res = calculateExpenseSplit({
          splitType: "equal",
          amountMinor: parsedAmount.amountMinor,
          participantIds: selectedParticipants,
        });
        return {
          valid: true,
          error: null,
          allocations: res.allocations,
          remainingMinor: 0,
        };
      } catch (err) {
        return {
          valid: false,
          error: err instanceof Error ? err.message : "Invalid split.",
          allocations: [],
          remainingMinor: parsedAmount.amountMinor,
        };
      }
    }

    // Exact split
    const exactAllocations: Array<{ userId: string; shareMinor: number }> = [];
    for (const userId of selectedParticipants) {
      const raw = exactInputs[userId] ?? "0";
      const parsedShare = parseMajorAmountToMinor(raw, baseCurrency);
      if (!parsedShare.ok) {
        return {
          valid: false,
          error: parsedShare.error,
          allocations: [],
          remainingMinor: parsedAmount.amountMinor,
        };
      }
      exactAllocations.push({ userId, shareMinor: parsedShare.amountMinor });
    }

    const allocatedSum = exactAllocations.reduce((s, a) => s + a.shareMinor, 0);
    const remainingMinor = parsedAmount.amountMinor - allocatedSum;

    try {
      const res = calculateExpenseSplit({
        splitType: "exact",
        amountMinor: parsedAmount.amountMinor,
        allocations: exactAllocations,
      });
      return {
        valid: true,
        error: null,
        allocations: res.allocations,
        remainingMinor: 0,
      };
    } catch (err) {
      return {
        valid: false,
        error:
          err instanceof FinancialSplitError
            ? err.message
            : "Allocated shares must match the expense total.",
        allocations: exactAllocations,
        remainingMinor,
      };
    }
  }, [parsedAmount, selectedParticipants, splitType, exactInputs, baseCurrency]);

  const hasSelectedIneligible = selectedParticipants.some(
    (id) => eligibilityByUser.get(id) === false
  );

  if (!open) return null;

  function handleDateChange(newLocal: string) {
    setDateEdited(true);
    setExpenseDateLocal(newLocal);
    const d = new Date(newLocal);
    if (Number.isNaN(d.getTime())) return;
    const iso = d.toISOString();
    // Automatically deselect non-overridden participants who are ineligible at the new date
    setSelectedParticipants((prev) =>
      prev.filter((id) => {
        const member = members.find((m) => m.userId === id);
        if (!member) return false;
        const eligible = isUserEligibleInPeriods(member.periods, tripId, id, iso);
        return eligible || overrideIds.includes(id);
      })
    );
  }

  function toggleParticipant(userId: string) {
    const isEligible = eligibilityByUser.get(userId) === true;
    const isSelected = selectedParticipants.includes(userId);

    if (!isEligible) {
      if (!isAdmin) return;
      if (isSelected) {
        setSelectedParticipants((prev) => prev.filter((id) => id !== userId));
        setOverrideIds((prev) => prev.filter((id) => id !== userId));
      } else {
        setSelectedParticipants((prev) => [...prev, userId]);
        setOverrideIds((prev) => [...prev, userId]);
      }
      return;
    }

    setSelectedParticipants((prev) =>
      isSelected ? prev.filter((id) => id !== userId) : [...prev, userId]
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setErrorMsg(null);

    if (!expenseIso) {
      setErrorMsg("Enter a valid expense date and time.");
      return;
    }
    if (!parsedAmount.ok || parsedAmount.amountMinor <= 0) {
      setErrorMsg(parsedAmount.ok ? "Amount must be greater than zero." : parsedAmount.error);
      return;
    }
    if (!splitPreview.valid) {
      setErrorMsg(splitPreview.error ?? "Fix the split allocations before saving.");
      return;
    }
    if (hasSelectedIneligible && (!isAdmin || !overrideReason.trim())) {
      setErrorMsg(
        "Admin override requires selecting eligible members or providing an audit reason."
      );
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        tripId,
        title,
        description,
        category,
        amountMinor: parsedAmount.amountMinor,
        currency: baseCurrency,
        paidBy,
        expenseDate: expenseIso,
        splitType,
        isFixedCost,
        notes: mergeNotesWithUpi(notes, upiId),
        participantIds: selectedParticipants,
        exactAllocations: splitType === "exact" ? splitPreview.allocations : undefined,
        overrideUserIds: overrideIds.filter((id) => selectedParticipants.includes(id)),
        overrideReason: hasSelectedIneligible ? overrideReason : null,
      };

      const res = editingExpense
        ? await updateExpenseAction({
            ...payload,
            expenseId: editingExpense.id,
            expectedVersion: editingExpense.version,
          })
        : await createExpenseAction(payload);

      if (!res.ok) {
        setErrorMsg(res.message);
        pushToast("error", res.message);
        return;
      }

      pushToast("success", res.message);
      onSuccess();
      onClose();
    } finally {
      setSubmitting(false);
    }
  }

  const memberNameById = new Map(members.map((m) => [m.userId, m.fullName]));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="expense-dialog-title"
    >
      <div
        className="fixed inset-0 bg-slate-950/55 backdrop-blur-[1px]"
        onClick={() => {
          if (!submitting) onClose();
        }}
      />
      <DialogMotion
        open={open}
        className="relative z-10 max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-5 shadow-xl sm:p-6"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2
              id="expense-dialog-title"
              className="text-base font-semibold text-slate-900 sm:text-lg"
            >
              {editingExpense ? `Edit Expense: ${editingExpense.title}` : "Add Trip Expense"}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              All splits calculate accurately in {baseCurrency} with zero rounding drift.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close expense dialog"
            disabled={submitting}
            onClick={onClose}
            className="cursor-pointer rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {errorMsg ? (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-900"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
        ) : null}

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1 sm:col-span-2">
              <label htmlFor="exp-title" className="text-xs font-medium text-slate-800">
                Title <span className="text-red-500">*</span>
              </label>
              <Input
                id="exp-title"
                placeholder="e.g. Jaipur Heritage Hotel"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                disabled={submitting}
                maxLength={160}
                required
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="exp-amount" className="text-xs font-medium text-slate-800">
                Amount ({baseCurrency}) <span className="text-red-500">*</span>
              </label>
              <Input
                id="exp-amount"
                type="text"
                inputMode="decimal"
                placeholder="1000.00"
                value={amountText}
                onChange={(e) => setAmountText(e.target.value)}
                disabled={submitting}
                className="font-mono"
                required
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <label htmlFor="exp-category" className="text-xs font-medium text-slate-800">
                Category
              </label>
              <select
                id="exp-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
                disabled={submitting}
                className="flex h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-800"
              >
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="exp-payer" className="text-xs font-medium text-slate-800">
                Paid By
              </label>
              <select
                id="exp-payer"
                value={paidBy}
                onChange={(e) => setPaidBy(e.target.value)}
                disabled={submitting}
                className="flex h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-800"
              >
                {members.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.fullName}
                    {m.status === "left" ? " (Departed)" : ""}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="exp-date" className="text-xs font-medium text-slate-800">
                Expense Date & Time
              </label>
              <Input
                id="exp-date"
                type="datetime-local"
                step="1"
                value={expenseDateLocal}
                onChange={(e) => handleDateChange(e.target.value)}
                disabled={submitting}
                className="text-xs"
                required
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label htmlFor="exp-desc" className="text-xs font-medium text-slate-800">
                Description
              </label>
              <Input
                id="exp-desc"
                placeholder="Optional summary or receipt details"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                disabled={submitting}
                maxLength={1000}
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="exp-notes" className="text-xs font-medium text-slate-800">
                Notes
              </label>
              <Input
                id="exp-notes"
                placeholder="Booking ref, table note..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                disabled={submitting}
                maxLength={1000}
              />
            </div>
          </div>

          <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="exp-upi"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-800"
              >
                <Smartphone className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                <span>UPI ID (Optional)</span>
              </label>
              {upiId.includes("@") && parsedAmount.ok && parsedAmount.amountMinor > 0 ? (
                <a
                  href={`upi://pay?pa=${encodeURIComponent(upiId.trim())}&pn=${encodeURIComponent(title.trim() || "TripSplit Expense")}&am=${encodeURIComponent(amountText.trim())}&cu=${encodeURIComponent(baseCurrency)}&tn=${encodeURIComponent(title.trim() || "TripSplit")}`}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 hover:underline"
                >
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  <span>Pay via UPI App</span>
                </a>
              ) : null}
            </div>
            <Input
              id="exp-upi"
              placeholder="e.g. friend@okaxis or merchant@ybl"
              value={upiId}
              onChange={(e) => setUpiId(e.target.value)}
              disabled={submitting}
              maxLength={120}
              className="mt-1.5 bg-white font-mono text-xs"
            />
          </div>

          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={isFixedCost}
              onChange={(e) => setIsFixedCost(e.target.checked)}
              disabled={submitting}
              className="h-4 w-4 rounded border-slate-300 accent-blue-600"
            />
            <span>Fixed / Advance Cost (e.g. pre-booked hotel, cab, or tickets)</span>
          </label>

          {/* Split Method & Eligibility-Checked Participants */}
          <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-900">
                Split Among Participants ({selectedParticipants.length})
              </span>
              <div
                role="tablist"
                aria-label="Split method"
                className="inline-flex rounded-lg bg-slate-200/80 p-0.5"
              >
                {(["equal", "exact"] as const).map((method) => (
                  <button
                    key={method}
                    type="button"
                    role="tab"
                    aria-selected={splitType === method}
                    onClick={() => setSplitType(method)}
                    className={`cursor-pointer rounded-md px-3 py-1 text-xs font-medium capitalize transition-colors ${
                      splitType === method
                        ? "bg-white text-slate-900 shadow-2xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {method === "equal" ? "Equal Split" : "Exact Amounts"}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              {members.map((member) => {
                const eligible = eligibilityByUser.get(member.userId) === true;
                const checked = selectedParticipants.includes(member.userId);
                const disabledCheckbox = (!eligible && !isAdmin) || submitting;

                return (
                  <div
                    key={member.userId}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-white px-3 py-2"
                  >
                    <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-xs">
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={disabledCheckbox}
                        onChange={() => toggleParticipant(member.userId)}
                        className="h-4 w-4 rounded border-slate-300 accent-blue-600"
                      />
                      <span className="truncate font-medium text-slate-900">{member.fullName}</span>
                      {!eligible ? (
                        <Badge variant="secondary" className="shrink-0 text-[10px]">
                          Not active at date
                        </Badge>
                      ) : null}
                      {!eligible && checked && isAdmin ? (
                        <Badge variant="violet" className="shrink-0 text-[10px]">
                          Admin override
                        </Badge>
                      ) : null}
                    </label>

                    {splitType === "exact" && checked ? (
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] text-slate-400">{baseCurrency}</span>
                        <Input
                          type="text"
                          inputMode="decimal"
                          aria-label={`Exact share for ${member.fullName}`}
                          placeholder="0.00"
                          value={exactInputs[member.userId] ?? ""}
                          onChange={(e) =>
                            setExactInputs((prev) => ({
                              ...prev,
                              [member.userId]: e.target.value,
                            }))
                          }
                          disabled={submitting}
                          className="h-8 w-28 font-mono text-xs"
                        />
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>

            {hasSelectedIneligible && isAdmin ? (
              <div className="space-y-1.5 rounded-lg border border-violet-200 bg-violet-50/70 p-3">
                <label
                  htmlFor="exp-override-reason"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-violet-950"
                >
                  <ShieldAlert className="h-3.5 w-3.5 text-violet-700" aria-hidden="true" />
                  <span>Admin Eligibility Override Reason (Required)</span>
                </label>
                <Input
                  id="exp-override-reason"
                  placeholder="e.g. Pre-booked flight included Neha before Day 4 arrival"
                  value={overrideReason}
                  onChange={(e) => setOverrideReason(e.target.value)}
                  disabled={submitting}
                  className="bg-white text-xs"
                  required
                />
              </div>
            ) : null}

            {/* Live Deterministic Engine Split Preview */}
            <div className="rounded-lg border border-slate-200 bg-white p-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2 text-xs">
                <span className="font-semibold text-slate-900">Calculated Split Preview</span>
                {splitPreview.valid ? (
                  <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Balanced exactly</span>
                  </span>
                ) : (
                  <span className="font-medium text-red-600">{splitPreview.error}</span>
                )}
              </div>

              {splitPreview.allocations.length > 0 ? (
                <ul className="mt-2 space-y-1 text-xs">
                  {splitPreview.allocations.map((alloc) => (
                    <li
                      key={alloc.userId}
                      className="flex items-center justify-between gap-2 text-slate-700"
                    >
                      <span className="truncate">
                        {memberNameById.get(alloc.userId) ?? "Participant"}
                        {alloc.userId === paidBy ? (
                          <span className="ml-1 text-[10px] font-medium text-blue-600">
                            (Payer)
                          </span>
                        ) : null}
                      </span>
                      <span className="font-mono font-semibold text-slate-900 tabular-nums">
                        {formatMinorCurrency(alloc.shareMinor, baseCurrency)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}

              {splitType === "exact" && parsedAmount.ok && splitPreview.remainingMinor !== 0 ? (
                <p className="mt-2 border-t border-slate-100 pt-1.5 font-mono text-[11px] font-medium text-amber-700 tabular-nums">
                  {splitPreview.remainingMinor > 0
                    ? `Unallocated: ${formatMinorCurrency(splitPreview.remainingMinor, baseCurrency)}`
                    : `Over-allocated by: ${formatMinorCurrency(Math.abs(splitPreview.remainingMinor), baseCurrency)}`}
                </p>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={submitting}
              onClick={onClose}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={submitting || !splitPreview.valid}>
              {submitting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : null}
              <span>{editingExpense ? "Save Changes" : "Save Expense"}</span>
            </Button>
          </div>
        </form>
      </DialogMotion>
    </div>
  );
}
