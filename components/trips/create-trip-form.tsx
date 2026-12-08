"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  BedDouble,
  Calendar,
  CheckCircle2,
  Coins,
  ExternalLink,
  Loader2,
  MapPin,
  Plane,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import {
  createTripAction,
  findCheapestTripPlansAction,
  recordPlannedBookingExpenseAction,
} from "@/app/(dashboard)/trips/actions";
import { StageNotice } from "@/components/shared/stage-notice";
import { useToast } from "@/components/shared/toast-provider";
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

        <Card className="min-w-0 lg:col-span-5">
          <CardHeader>
            <div className="flex items-start justify-between gap-2">
              <div>
                <CardTitle className="inline-flex items-center gap-2 text-base">
                  <Sparkles className="h-4 w-4 text-blue-600" aria-hidden="true" />
                  <span>Cheapest Plans Online</span>
                </CardTitle>
                <CardDescription>
                  Powered by Gemini — shows budget transport, stays, and saving tips as soon as you
                  plan your trip.
                </CardDescription>
              </div>
              {cheapestPlans ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={plansLoading}
                  onClick={handlePreviewPlans}
                  aria-label="Refresh cheapest plans"
                  className="shrink-0"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${plansLoading ? "animate-spin" : ""}`}
                    aria-hidden="true"
                  />
                </Button>
              ) : null}
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {plansLoading ? (
              <div className="space-y-3 rounded-xl border border-blue-100 bg-blue-50/50 p-4 text-xs text-blue-900">
                <div className="flex items-center gap-2 font-medium">
                  <Loader2 className="h-4 w-4 animate-spin text-blue-600" aria-hidden="true" />
                  <span>Searching cheapest online travel &amp; stay plans with Gemini...</span>
                </div>
                <p className="text-blue-700/80">
                  Comparing routes and budget stays for {originName || "your origin"} →{" "}
                  {destinationName || "your destination"}.
                </p>
              </div>
            ) : plansError ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-xs text-amber-900"
              >
                <AlertCircle
                  className="mt-0.5 h-4 w-4 shrink-0 text-amber-600"
                  aria-hidden="true"
                />
                <span>{plansError}</span>
              </div>
            ) : cheapestPlans ? (
              <div className="space-y-4 text-xs">
                <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3">
                  <p className="font-medium text-slate-900">{cheapestPlans.summary}</p>
                  <p className="mt-1.5 font-semibold text-emerald-700">
                    Estimated Budget / Person: {cheapestPlans.estimatedBudgetPerPerson}
                  </p>
                </div>

                {cheapestPlans.transportOptions.length > 0 ? (
                  <div className="space-y-2">
                    <h3 className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
                      <Plane className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                      <span>Cheapest Transport</span>
                    </h3>
                    <ul className="space-y-2">
                      {cheapestPlans.transportOptions.map((opt, idx) => {
                        const itemKey = `t-${idx}`;
                        const isLogged = Boolean(loggedKeys[itemKey]);
                        const isBusy = loggingKey === itemKey;
                        return (
                          <li
                            key={`${opt.mode}-${opt.providerOrRoute}-${idx}`}
                            className="space-y-2 rounded-lg border border-slate-200 bg-white p-2.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-slate-900">
                                {opt.mode} · {opt.providerOrRoute}
                              </span>
                              <span className="shrink-0 font-mono font-semibold text-emerald-700">
                                {opt.estimatedPrice}
                              </span>
                            </div>
                            {opt.tip ? <p className="text-slate-600">{opt.tip}</p> : null}
                            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2">
                              <a
                                href={opt.bookingUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline"
                              >
                                <ExternalLink className="h-3 w-3" aria-hidden="true" />
                                <span>Open Booking Page</span>
                              </a>
                              {isLogged ? (
                                <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                                  <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                                  <span>Logged to Expenses</span>
                                </span>
                              ) : (
                                <div className="flex items-center gap-1.5">
                                  <Input
                                    type="text"
                                    inputMode="decimal"
                                    aria-label={`Amount for ${opt.mode}`}
                                    placeholder={baseCurrency}
                                    value={bookingAmounts[itemKey] ?? ""}
                                    onChange={(e) =>
                                      setBookingAmounts((prev) => ({
                                        ...prev,
                                        [itemKey]: e.target.value,
                                      }))
                                    }
                                    className="h-7 w-20 px-2 font-mono text-[11px]"
                                  />
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    disabled={isBusy}
                                    onClick={() =>
                                      handleBookAndLog({
                                        key: itemKey,
                                        title: `${opt.mode}: ${opt.providerOrRoute}`,
                                        category: "transport",
                                        bookingUrl: opt.bookingUrl,
                                        description: `${originName} → ${destinationName}`,
                                      })
                                    }
                                    className="h-7 px-2 text-[11px]"
                                  >
                                    {isBusy ? (
                                      <Loader2
                                        className="h-3 w-3 animate-spin"
                                        aria-hidden="true"
                                      />
                                    ) : (
                                      <span>Book &amp; Log</span>
                                    )}
                                  </Button>
                                </div>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ) : null}

                {cheapestPlans.stayOptions.length > 0 ? (
                  <div className="space-y-2">
                    <h3 className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
                      <BedDouble className="h-3.5 w-3.5 text-violet-600" aria-hidden="true" />
                      <span>Budget Stays</span>
                    </h3>
                    <ul className="space-y-2">
                      {cheapestPlans.stayOptions.map((stay, idx) => {
                        const itemKey = `s-${idx}`;
                        const isLogged = Boolean(loggedKeys[itemKey]);
                        const isBusy = loggingKey === itemKey;
                        return (
                          <li
                            key={`${stay.type}-${stay.areaOrExample}-${idx}`}
                            className="space-y-2 rounded-lg border border-slate-200 bg-white p-2.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-slate-900">
                                {stay.type} · {stay.areaOrExample}
                              </span>
                              <span className="shrink-0 font-mono font-semibold text-emerald-700">
                                {stay.estimatedPricePerNight}
                              </span>
                            </div>
                            {stay.tip ? <p className="text-slate-600">{stay.tip}</p> : null}
                            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2">
                              <a
                                href={stay.bookingUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline"
                              >
                                <ExternalLink className="h-3 w-3" aria-hidden="true" />
                                <span>Open Booking Page</span>
                              </a>
                              {isLogged ? (
                                <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                                  <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                                  <span>Logged to Expenses</span>
                                </span>
                              ) : (
                                <div className="flex items-center gap-1.5">
                                  <Input
                                    type="text"
                                    inputMode="decimal"
                                    aria-label={`Amount for ${stay.type}`}
                                    placeholder={baseCurrency}
                                    value={bookingAmounts[itemKey] ?? ""}
                                    onChange={(e) =>
                                      setBookingAmounts((prev) => ({
                                        ...prev,
                                        [itemKey]: e.target.value,
                                      }))
                                    }
                                    className="h-7 w-20 px-2 font-mono text-[11px]"
                                  />
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    disabled={isBusy}
                                    onClick={() =>
                                      handleBookAndLog({
                                        key: itemKey,
                                        title: `${stay.type}: ${stay.areaOrExample}`,
                                        category: "accommodation",
                                        bookingUrl: stay.bookingUrl,
                                        description: `Stay in ${destinationName}`,
                                      })
                                    }
                                    className="h-7 px-2 text-[11px]"
                                  >
                                    {isBusy ? (
                                      <Loader2
                                        className="h-3 w-3 animate-spin"
                                        aria-hidden="true"
                                      />
                                    ) : (
                                      <span>Book &amp; Log</span>
                                    )}
                                  </Button>
                                </div>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ) : null}

                {cheapestPlans.savingTips.length > 0 ? (
                  <div className="space-y-1.5">
                    <h3 className="text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
                      Money-Saving Tips
                    </h3>
                    <ul className="list-disc space-y-1 pl-4 text-slate-700">
                      {cheapestPlans.savingTips.map((tip, idx) => (
                        <li key={idx}>{tip}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {cheapestPlans.sources.length > 0 ? (
                  <div className="border-t border-slate-100 pt-2.5">
                    <p className="mb-1.5 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
                      Web Sources
                    </p>
                    <ul className="space-y-1">
                      {cheapestPlans.sources.map((src) => (
                        <li key={src.url}>
                          <a
                            href={src.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex max-w-full items-center gap-1 truncate text-[11px] text-blue-600 hover:underline"
                          >
                            <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                            <span className="truncate">{src.title}</span>
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 p-4 text-xs text-slate-600">
                Fill in your Origin, Destination, and Dates, then click{" "}
                <span className="font-semibold text-slate-800">Plan Trip</span> (or{" "}
                <span className="font-semibold text-slate-800">Preview Cheapest Plans</span>) to see
                the cheapest online transport and stay options right here.
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
