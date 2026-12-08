"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Loader2, Smartphone } from "lucide-react";
import { createExpenseAction } from "@/app/(dashboard)/trips/[tripId]/expenses/actions";
import { useToast } from "@/components/shared/toast-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { isUserEligibleInPeriods } from "@/engines/membership-eligibility";
import { parseMajorAmountToMinor } from "@/engines/money";
import type { ExpenseMemberOption } from "@/services/expenses.service";
import type { ExpenseCategory } from "@/types";

export function QuickUpiExpenseCard({
  tripId,
  baseCurrency,
  currentUserId,
  members,
}: {
  tripId: string;
  baseCurrency: string;
  currentUserId: string;
  members: ReadonlyArray<ExpenseMemberOption>;
}) {
  const router = useRouter();
  const { pushToast } = useToast();

  const [upiPayee, setUpiPayee] = React.useState("");
  const [upiAmount, setUpiAmount] = React.useState("");
  const [upiTitle, setUpiTitle] = React.useState("");
  const [loggingUpi, setLoggingUpi] = React.useState(false);

  async function handleQuickUpiSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (loggingUpi) return;

    const trimmedPayee = upiPayee.trim();
    const trimmedTitle = upiTitle.trim() || (trimmedPayee ? `UPI: ${trimmedPayee}` : "UPI Payment");

    const parsed = parseMajorAmountToMinor(upiAmount, baseCurrency);
    if (!parsed.ok || parsed.amountMinor <= 0) {
      pushToast("error", parsed.ok ? "Enter an amount greater than zero." : parsed.error);
      return;
    }

    const nowIso = new Date().toISOString();
    const eligibleIds = members
      .filter((m) => isUserEligibleInPeriods(m.periods, tripId, m.userId, nowIso))
      .map((m) => m.userId);
    const participantIds = eligibleIds.length > 0 ? eligibleIds : [currentUserId];

    setLoggingUpi(true);
    try {
      const res = await createExpenseAction({
        tripId,
        title: trimmedTitle.slice(0, 160),
        description: trimmedPayee ? `Paid via UPI to ${trimmedPayee}` : "Paid via UPI",
        category: "miscellaneous" as ExpenseCategory,
        amountMinor: parsed.amountMinor,
        currency: baseCurrency,
        paidBy: currentUserId,
        expenseDate: nowIso,
        splitType: "equal",
        isFixedCost: false,
        notes: trimmedPayee ? `[UPI: ${trimmedPayee}]` : "[UPI]",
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

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="inline-flex items-center gap-2 text-sm">
          <Smartphone className="h-4 w-4 text-blue-600" aria-hidden="true" />
          <span>Quick UPI Expense</span>
        </CardTitle>
        <CardDescription className="text-xs">
          Log a UPI payment in one step—splits equally across active members and updates Analytics.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleQuickUpiSubmit} className="grid gap-2.5 sm:grid-cols-12">
          <Input
            placeholder="UPI ID (optional, e.g. friend@ybl)"
            aria-label="UPI ID"
            value={upiPayee}
            onChange={(e) => setUpiPayee(e.target.value)}
            disabled={loggingUpi}
            className="h-9 font-mono text-xs sm:col-span-4"
          />
          <Input
            type="text"
            inputMode="decimal"
            placeholder={`Amount (${baseCurrency})`}
            aria-label="UPI amount"
            value={upiAmount}
            onChange={(e) => setUpiAmount(e.target.value)}
            disabled={loggingUpi}
            className="h-9 font-mono text-xs sm:col-span-2"
            required
          />
          <Input
            placeholder="For (e.g. Cab, Dinner)"
            aria-label="UPI payment title"
            value={upiTitle}
            onChange={(e) => setUpiTitle(e.target.value)}
            disabled={loggingUpi}
            className="h-9 text-xs sm:col-span-4"
            required
          />
          <Button
            type="submit"
            size="sm"
            disabled={loggingUpi}
            className="h-9 text-xs sm:col-span-2"
          >
            {loggingUpi ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <span>Add Expense</span>
            )}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
