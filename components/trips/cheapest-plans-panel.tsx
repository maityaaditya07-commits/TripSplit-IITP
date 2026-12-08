"use client";

import * as React from "react";
import {
  AlertCircle,
  BedDouble,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Plane,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { CheapestTripPlansResult } from "@/services/gemini-plans.service";

interface BookingOptionCardProps {
  itemKey: string;
  label: string;
  priceLabel: string;
  tip: string;
  bookingUrl: string;
  baseCurrency: string;
  amountValue: string;
  isLogged: boolean;
  isBusy: boolean;
  onAmountChange: (value: string) => void;
  onBookAndLog: () => void;
}

function BookingOptionCard({
  label,
  priceLabel,
  tip,
  bookingUrl,
  baseCurrency,
  amountValue,
  isLogged,
  isBusy,
  onAmountChange,
  onBookAndLog,
}: BookingOptionCardProps) {
  return (
    <li className="space-y-2 rounded-lg border border-slate-200 bg-white p-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-slate-900">{label}</span>
        <span className="shrink-0 font-mono font-semibold text-emerald-700">{priceLabel}</span>
      </div>
      {tip ? <p className="text-slate-600">{tip}</p> : null}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2">
        <a
          href={bookingUrl}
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
              aria-label={`Amount for ${label}`}
              placeholder={baseCurrency}
              value={amountValue}
              onChange={(e) => onAmountChange(e.target.value)}
              className="h-7 w-20 px-2 font-mono text-[11px]"
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isBusy}
              onClick={onBookAndLog}
              className="h-7 px-2 text-[11px]"
            >
              {isBusy ? (
                <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
              ) : (
                <span>Book &amp; Log</span>
              )}
            </Button>
          </div>
        )}
      </div>
    </li>
  );
}

export function CheapestPlansPanel({
  originName,
  destinationName,
  baseCurrency,
  plansLoading,
  plansError,
  cheapestPlans,
  bookingAmounts,
  loggingKey,
  loggedKeys,
  onRefresh,
  onAmountChange,
  onBookAndLog,
}: {
  originName: string;
  destinationName: string;
  baseCurrency: string;
  plansLoading: boolean;
  plansError: string | null;
  cheapestPlans: CheapestTripPlansResult | null;
  bookingAmounts: Record<string, string>;
  loggingKey: string | null;
  loggedKeys: Record<string, boolean>;
  onRefresh: () => void;
  onAmountChange: (key: string, value: string) => void;
  onBookAndLog: (params: {
    key: string;
    title: string;
    category: "transport" | "accommodation";
    bookingUrl: string;
    description: string;
  }) => void;
}) {
  return (
    <Card className="min-w-0 lg:col-span-5">
      <CardHeader>
        <div className="flex items-start justify-between gap-2">
          <div>
            <CardTitle className="inline-flex items-center gap-2 text-base">
              <Sparkles className="h-4 w-4 text-blue-600" aria-hidden="true" />
              <span>Cheapest Plans Online</span>
            </CardTitle>
            <CardDescription>
              Powered by Gemini — shows budget transport, stays, and saving tips as soon as you plan
              your trip.
            </CardDescription>
          </div>
          {cheapestPlans ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={plansLoading}
              onClick={onRefresh}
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
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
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
                    return (
                      <BookingOptionCard
                        key={`${opt.mode}-${opt.providerOrRoute}-${idx}`}
                        itemKey={itemKey}
                        label={`${opt.mode} · ${opt.providerOrRoute}`}
                        priceLabel={opt.estimatedPrice}
                        tip={opt.tip}
                        bookingUrl={opt.bookingUrl}
                        baseCurrency={baseCurrency}
                        amountValue={bookingAmounts[itemKey] ?? ""}
                        isLogged={Boolean(loggedKeys[itemKey])}
                        isBusy={loggingKey === itemKey}
                        onAmountChange={(val) => onAmountChange(itemKey, val)}
                        onBookAndLog={() =>
                          onBookAndLog({
                            key: itemKey,
                            title: `${opt.mode}: ${opt.providerOrRoute}`,
                            category: "transport",
                            bookingUrl: opt.bookingUrl,
                            description: `${originName} → ${destinationName}`,
                          })
                        }
                      />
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
                    return (
                      <BookingOptionCard
                        key={`${stay.type}-${stay.areaOrExample}-${idx}`}
                        itemKey={itemKey}
                        label={`${stay.type} · ${stay.areaOrExample}`}
                        priceLabel={stay.estimatedPricePerNight}
                        tip={stay.tip}
                        bookingUrl={stay.bookingUrl}
                        baseCurrency={baseCurrency}
                        amountValue={bookingAmounts[itemKey] ?? ""}
                        isLogged={Boolean(loggedKeys[itemKey])}
                        isBusy={loggingKey === itemKey}
                        onAmountChange={(val) => onAmountChange(itemKey, val)}
                        onBookAndLog={() =>
                          onBookAndLog({
                            key: itemKey,
                            title: `${stay.type}: ${stay.areaOrExample}`,
                            category: "accommodation",
                            bookingUrl: stay.bookingUrl,
                            description: `Stay in ${destinationName}`,
                          })
                        }
                      />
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
            <span className="font-semibold text-slate-800">Preview Cheapest Plans</span>) to see the
            cheapest online transport and stay options right here.
          </div>
        )}
      </CardContent>
    </Card>
  );
}
