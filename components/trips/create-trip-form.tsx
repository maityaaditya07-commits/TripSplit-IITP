"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  Calendar,
  CheckCircle2,
  Coins,
  Loader2,
  MapPin,
  Sparkles,
} from "lucide-react";
import {
  createTripAction,
  findCheapestTripPlansAction,
  recordPlannedBookingExpenseAction,
} from "@/app/(dashboard)/trips/actions";
import { StageNotice } from "@/components/shared/stage-notice";
import { useToast } from "@/components/shared/toast-provider";
import { CheapestPlansPanel } from "@/components/trips/cheapest-plans-panel";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { SUPPORTED_CURRENCIES } from "@/lib/constants/trip";
import { createTripSchema } from "@/lib/validations/trips";
import type { CheapestTripPlansResult } from "@/services/gemini-plans.service";

export function CreateTripForm({
  supabaseConfigured,
  authenticated,
}: {
  supabaseConfigured: boolean;
  authenticated: boolean;
}) {
  const router = useRouter();
  const { pushToast } = useToast();

  const [name, setName] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [originName, setOriginName] = React.useState("");
  const [destinationName, setDestinationName] = React.useState("");
  const [startDate, setStartDate] = React.useState("");
  const [endDate, setEndDate] = React.useState("");
  const [baseCurrency, setBaseCurrency] = React.useState("INR");
  const [submitting, setSubmitting] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [createdTripId, setCreatedTripId] = React.useState<string | null>(null);

  const [plansLoading, setPlansLoading] = React.useState(false);
  const [plansError, setPlansError] = React.useState<string | null>(null);
  const [cheapestPlans, setCheapestPlans] = React.useState<CheapestTripPlansResult | null>(null);
  const [bookingAmounts, setBookingAmounts] = React.useState<Record<string, string>>({});
  const [loggingKey, setLoggingKey] = React.useState<string | null>(null);
  const [loggedKeys, setLoggedKeys] = React.useState<Record<string, boolean>>({});

  const canSubmit = supabaseConfigured && authenticated;

  async function fetchCheapestPlans(params: {
    tripName?: string;
    originName: string;
    destinationName: string;
    startDate: string;
    endDate: string;
    baseCurrency: string;
  }) {
    setPlansLoading(true);
    setPlansError(null);
    try {
      const res = await findCheapestTripPlansAction(params);
      if (!res.ok || !res.data) {
        setPlansError(res.message);
        return;
      }
      const nextAmounts: Record<string, string> = {};
      res.data.transportOptions.forEach((opt, idx) => {
        if (opt.estimatedAmountNumber) {
          nextAmounts[`t-${idx}`] = String(opt.estimatedAmountNumber);
        }
      });
      res.data.stayOptions.forEach((stay, idx) => {
        if (stay.estimatedAmountNumber) {
          nextAmounts[`s-${idx}`] = String(stay.estimatedAmountNumber);
        }
      });
      setBookingAmounts(nextAmounts);
      setLoggedKeys({});
      setCheapestPlans(res.data);
    } finally {
      setPlansLoading(false);
    }
  }

  async function handleBookAndLog(params: {
    key: string;
    title: string;
    category: "transport" | "accommodation";
    bookingUrl: string;
    description: string;
  }) {
    window.open(params.bookingUrl, "_blank", "noopener,noreferrer");

    if (!createdTripId) {
      pushToast(
        "success",
        "Opened booking link. Click Plan Trip first to auto-log it to Expenses."
      );
      return;
    }

    const amountText = (bookingAmounts[params.key] ?? "").trim();
    if (!amountText) {
      pushToast("error", "Enter an estimated amount to log this booking to Expenses.");
      return;
    }

    setLoggingKey(params.key);
    try {
      const res = await recordPlannedBookingExpenseAction({
        tripId: createdTripId,
        title: params.title,
        category: params.category,
        amountText,
        currency: baseCurrency,
        bookingUrl: params.bookingUrl,
        description: params.description,
      });
      if (!res.ok) {
        pushToast("error", res.message);
        return;
      }
      setLoggedKeys((prev) => ({ ...prev, [params.key]: true }));
      pushToast("success", "Booking logged to Trip Expenses & Analytics.");
      router.refresh();
    } finally {
      setLoggingKey(null);
    }
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit || submitting) return;

    setErrorMsg(null);

    const parsed = createTripSchema.safeParse({
      name,
      description,
      originName,
      destinationName,
      startDate,
      endDate,
      baseCurrency,
    });

    if (!parsed.success) {
      setErrorMsg(parsed.error.issues[0]?.message ?? "Please check your trip details.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await createTripAction(parsed.data);
      if (!res.ok || !res.data?.tripId) {
        setErrorMsg(res.message);
        pushToast("error", res.message);
        return;
      }

      setCreatedTripId(res.data.tripId);
      pushToast("success", "Trip created! Fetching cheapest online plans with Gemini...");
      router.refresh();
      await fetchCheapestPlans({
        tripName: parsed.data.name,
        originName: parsed.data.originName,
        destinationName: parsed.data.destinationName,
        startDate: parsed.data.startDate,
        endDate: parsed.data.endDate,
        baseCurrency: parsed.data.baseCurrency,
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handlePreviewPlans() {
    if (!canSubmit || plansLoading) return;
    if (!originName.trim() || !destinationName.trim() || !startDate || !endDate) {
      setPlansError("Enter Origin, Primary Destination, Start Date, and End Date first.");
      return;
    }
    await fetchCheapestPlans({
      tripName: name.trim() || undefined,
      originName: originName.trim(),
      destinationName: destinationName.trim(),
      startDate,
      endDate,
      baseCurrency,
    });
  }

  return (
    <div className="space-y-5">
      {!supabaseConfigured ? (
        <StageNotice
          tone="blue"
          title="Workspace Sync Unavailable"
          description="Connect your workspace sync service before creating live group trips."
        />
      ) : !authenticated ? (
        <StageNotice
          tone="violet"
          title="Sign In Required to Create a Trip"
          description="Sign in with Google, Mobile OTP, or Email so your new trip and admin ownership are saved securely."
        />
      ) : null}

      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="min-w-0 lg:col-span-7">
          <CardHeader>
            <CardTitle>Trip Foundation Details</CardTitle>
            <CardDescription>
              Creates the trip, assigns you as Owner/Admin, and opens your initial membership period
              atomically.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {errorMsg ? (
              <div
                role="alert"
                className="mb-4 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-900 sm:text-sm"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
                <span>{errorMsg}</span>
              </div>
            ) : null}

            <form onSubmit={onSubmit} className="space-y-5">
              <div className="space-y-1.5">
                <label htmlFor="trip-name" className="text-sm font-medium text-slate-800">
                  Trip Name <span className="text-red-500">*</span>
                </label>
                <Input
                  id="trip-name"
                  placeholder="e.g. Rajasthan Winter Circuit"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  disabled={!canSubmit || submitting}
                  maxLength={120}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="trip-description" className="text-sm font-medium text-slate-800">
                  Description
                </label>
                <textarea
                  id="trip-description"
                  rows={3}
                  placeholder="Share notes, goals, or key bookings for your group..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  disabled={!canSubmit || submitting}
                  maxLength={2000}
                  className="flex w-full rounded-xl border border-slate-200/90 bg-white/85 px-3 py-2 text-sm text-zinc-950 placeholder:text-slate-400 focus-visible:border-[var(--brand-blue)] focus-visible:ring-2 focus-visible:ring-blue-500/20 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label
                    htmlFor="trip-origin"
                    className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-800"
                  >
                    <MapPin className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                    <span>Origin</span>
                  </label>
                  <Input
                    id="trip-origin"
                    placeholder="e.g. New Delhi"
                    value={originName}
                    onChange={(e) => setOriginName(e.target.value)}
                    disabled={!canSubmit || submitting}
                    maxLength={160}
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="trip-destination"
                    className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-800"
                  >
                    <MapPin className="h-3.5 w-3.5 text-violet-600" aria-hidden="true" />
                    <span>Primary Destination</span>
                  </label>
                  <Input
                    id="trip-destination"
                    placeholder="e.g. Udaipur"
                    value={destinationName}
                    onChange={(e) => setDestinationName(e.target.value)}
                    disabled={!canSubmit || submitting}
                    maxLength={160}
                    required
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <label
                    htmlFor="trip-start"
                    className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-800"
                  >
                    <Calendar className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                    <span>Start Date</span>
                  </label>
                  <Input
                    id="trip-start"
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    disabled={!canSubmit || submitting}
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="trip-end"
                    className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-800"
                  >
                    <Calendar className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                    <span>End Date</span>
                  </label>
                  <Input
                    id="trip-end"
                    type="date"
                    value={endDate}
                    min={startDate || undefined}
                    onChange={(e) => setEndDate(e.target.value)}
                    disabled={!canSubmit || submitting}
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="trip-currency"
                    className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-800"
                  >
                    <Coins className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                    <span>Base Currency</span>
                  </label>
                  <select
                    id="trip-currency"
                    value={baseCurrency}
                    onChange={(e) => setBaseCurrency(e.target.value)}
                    disabled={!canSubmit || submitting}
                    className="flex h-10 w-full rounded-xl border border-slate-200/90 bg-white/85 px-3 py-2 text-sm text-zinc-900 focus-visible:border-[var(--brand-blue)] focus-visible:ring-2 focus-visible:ring-blue-500/20 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {SUPPORTED_CURRENCIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.code} ({c.symbol}) — {c.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                <Button
                  type="button"
                  variant="outline"
                  disabled={!canSubmit || plansLoading || submitting}
                  onClick={handlePreviewPlans}
                  className="gap-1.5"
                >
                  {plansLoading ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Sparkles className="h-4 w-4 text-blue-600" aria-hidden="true" />
                  )}
                  <span>Preview Cheapest Plans</span>
                </Button>

                <div className="flex flex-wrap items-center gap-3">
                  <Link href="/trips">
                    <Button variant="outline" type="button" disabled={submitting}>
                      Cancel
                    </Button>
                  </Link>
                  {!authenticated && supabaseConfigured ? (
                    <Link href="/login?next=/trips/new">
                      <Button type="button">Sign In to Create Trip</Button>
                    </Link>
                  ) : (
                    <Button type="submit" disabled={!canSubmit || submitting}>
                      {submitting ? (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      ) : null}
                      <span>{createdTripId ? "Create Another Trip" : "Plan Trip"}</span>
                    </Button>
                  )}
                </div>
              </div>
            </form>

            {createdTripId ? (
              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3">
                <div className="flex items-center gap-2 text-xs font-medium text-emerald-950 sm:text-sm">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
                  <span>Trip saved to your workspace!</span>
                </div>
                <Link href={`/trips/${createdTripId}/overview`}>
                  <Button size="sm" className="gap-1.5">
                    <span>Open Trip Workspace</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                </Link>
              </div>
            ) : null}
          </CardContent>
        </Card>

        <CheapestPlansPanel
          originName={originName}
          destinationName={destinationName}
          baseCurrency={baseCurrency}
          plansLoading={plansLoading}
          plansError={plansError}
          cheapestPlans={cheapestPlans}
          bookingAmounts={bookingAmounts}
          loggingKey={loggingKey}
          loggedKeys={loggedKeys}
          onRefresh={handlePreviewPlans}
          onAmountChange={(key, value) =>
            setBookingAmounts((prev) => ({
              ...prev,
              [key]: value,
            }))
          }
          onBookAndLog={handleBookAndLog}
        />
      </div>
    </div>
  );
}
