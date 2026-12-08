"use client";

import { CheckCircle2, ShieldAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { formatMinorCurrency } from "@/lib/utils";
import type { ExpenseMemberOption } from "@/services/expenses.service";
import type { SplitType } from "@/types";

export interface SplitPreviewState {
  valid: boolean;
  error: string | null;
  allocations: Array<{ userId: string; shareMinor: number }>;
  remainingMinor: number;
}

interface ExpenseSplitSectionProps {
  baseCurrency: string;
  paidBy: string;
  splitType: SplitType;
  submitting: boolean;
  isAdmin: boolean;
  hasAmount: boolean;
  members: readonly ExpenseMemberOption[];
  eligibilityByUser: ReadonlyMap<string, boolean>;
  selectedParticipants: readonly string[];
  exactInputs: Record<string, string>;
  hasSelectedIneligible: boolean;
  overrideReason: string;
  splitPreview: SplitPreviewState;
  memberNameById: ReadonlyMap<string, string>;
  onSplitTypeChange: (method: SplitType) => void;
  onToggleParticipant: (userId: string) => void;
  onExactInputChange: (userId: string, value: string) => void;
  onOverrideReasonChange: (value: string) => void;
}

export function ExpenseSplitSection({
  baseCurrency,
  paidBy,
  splitType,
  submitting,
  isAdmin,
  hasAmount,
  members,
  eligibilityByUser,
  selectedParticipants,
  exactInputs,
  hasSelectedIneligible,
  overrideReason,
  splitPreview,
  memberNameById,
  onSplitTypeChange,
  onToggleParticipant,
  onExactInputChange,
  onOverrideReasonChange,
}: ExpenseSplitSectionProps) {
  return (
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
              onClick={() => onSplitTypeChange(method)}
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
                  onChange={() => onToggleParticipant(member.userId)}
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
                    onChange={(e) => onExactInputChange(member.userId, e.target.value)}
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
            onChange={(e) => onOverrideReasonChange(e.target.value)}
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
                    <span className="ml-1 text-[10px] font-medium text-blue-600">(Payer)</span>
                  ) : null}
                </span>
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  {formatMinorCurrency(alloc.shareMinor, baseCurrency)}
                </span>
              </li>
            ))}
          </ul>
        ) : null}

        {splitType === "exact" && hasAmount && splitPreview.remainingMinor !== 0 ? (
          <p className="mt-2 border-t border-slate-100 pt-1.5 font-mono text-[11px] font-medium text-amber-700 tabular-nums">
            {splitPreview.remainingMinor > 0
              ? `Unallocated: ${formatMinorCurrency(splitPreview.remainingMinor, baseCurrency)}`
              : `Over-allocated by: ${formatMinorCurrency(Math.abs(splitPreview.remainingMinor), baseCurrency)}`}
          </p>
        ) : null}
      </div>
    </div>
  );
}
