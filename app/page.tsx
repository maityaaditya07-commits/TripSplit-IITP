import Link from "next/link";
import {
  ArrowRight,
  Bus,
  Calculator,
  Car,
  CheckCircle2,
  MapPin,
  ShieldCheck,
  Train,
  Users,
} from "lucide-react";
import {
  PageTransition,
  ScrollFadeIn,
  StaggerContainer,
  StaggerItem,
  InteractiveCard,
} from "@/components/motion/primitives";
import { BrandLogo } from "@/components/shared/brand-logo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const CORE_CAPABILITIES = [
  {
    icon: MapPin,
    title: "Multi-Stop Routes & Travel Legs",
    description:
      "Add intermediate stops at any time and assign distinct transport modes—car, train, bus, flight, bike, or walking—to every leg.",
    accent: "text-blue-600 bg-blue-50/90 border-blue-200/70",
  },
  {
    icon: Users,
    title: "Late Joiners & Early Departures",
    description:
      "Record exact join and leave timestamps so members are only charged for expenses incurred during their active trip window.",
    accent: "text-zinc-900 bg-slate-100/90 border-slate-200/80",
  },
  {
    icon: Calculator,
    title: "Exact Zero-Drift Settlements",
    description:
      "Fair, paise-accurate expense splitting with zero rounding drift and the fewest possible repayment transfers across the group.",
    accent: "text-emerald-700 bg-emerald-50/90 border-emerald-200/70",
  },
] as const;

const ILLUSTRATIVE_STOPS = [
  { city: "Delhi", leg: "Train · Leg 1", note: "Day 1 Departure" },
  { city: "Jaipur", leg: "Cab · Leg 2", note: "Hotel booked upfront" },
  { city: "Ajmer", leg: "Bus · Leg 3", note: "Stop inserted Day 3" },
  { city: "Pushkar", leg: "Car · Leg 4", note: "Late joiner arrives" },
] as const;

export default function LandingPage() {
  return (
    <div className="flex min-h-screen flex-col text-zinc-950">
      {/* Public Top Navigation */}
      <header className="sticky top-0 z-30 border-b border-white/80 bg-white/75 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <BrandLogo variant="light" href="/" />
          <nav aria-label="Public navigation" className="flex items-center gap-2 sm:gap-3">
            <Link href="/login">
              <Button variant="ghost" size="sm">
                Sign In
              </Button>
            </Link>
            <Link href="/dashboard">
              <Button size="sm" className="gap-1.5">
                <span>Workspace</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </Link>
          </nav>
        </div>
      </header>

      <main id="main-content" className="flex-1">
        {/* Hero Section */}
        <section className="border-b border-slate-200/60 bg-white/45 backdrop-blur-sm">
          <PageTransition className="mx-auto grid max-w-6xl gap-10 px-4 py-12 sm:px-6 sm:py-16 lg:grid-cols-12 lg:items-center lg:gap-12 lg:px-8 lg:py-20">
            <div className="space-y-6 lg:col-span-7">
              <Badge variant="violet" className="gap-1.5 px-3 py-1">
                <ShieldCheck className="h-3.5 w-3.5 text-blue-400" aria-hidden="true" />
                <span>Collaborative Group Travel Ledger</span>
              </Badge>

              <h1 className="text-3xl font-bold tracking-tight text-zinc-950 sm:text-4xl lg:text-5xl lg:leading-[1.1]">
                Plan multi-stop trips. Split every rupee fairly.
              </h1>

              <p className="max-w-xl text-base leading-relaxed text-slate-600 sm:text-lg">
                TripSplit replaces scattered chat threads and messy spreadsheets with one shared
                workspace for multi-stop itineraries, per-leg transport modes, late-joiner expense
                rules, and clear group settlements.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Link href="/dashboard">
                  <Button size="lg" className="gap-2">
                    <span>Open Workspace</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </Link>
                <Link href="/trips/new">
                  <Button variant="outline" size="lg">
                    Plan a New Trip
                  </Button>
                </Link>
              </div>

              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-2 text-xs font-medium text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                  Zero rounding drift
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                  Private invite-only groups
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                  Designed for desktop &amp; mobile
                </span>
              </div>
            </div>

            {/* Illustrative Route Preview Card */}
            <ScrollFadeIn delay={0.1} className="lg:col-span-5">
              <Card className="overflow-hidden border-white/80 shadow-[0_20px_50px_-20px_rgba(9,9,11,0.16)]">
                <CardHeader className="liquid-glass-dark border-b border-white/10 text-white">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold tracking-wider text-blue-400 uppercase">
                      Sample Route
                    </span>
                    <span className="rounded-full bg-white/10 px-2.5 py-0.5 font-mono text-[11px] text-slate-200">
                      Multi-Leg Journey
                    </span>
                  </div>
                  <CardTitle className="pt-1 text-lg text-white">Rajasthan Circuit</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 pt-5">
                  {ILLUSTRATIVE_STOPS.map((stop, idx) => (
                    <div
                      key={stop.city}
                      className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/70 bg-white/75 px-3.5 py-2.5 backdrop-blur-sm transition-colors hover:bg-white"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-zinc-950 font-mono text-xs font-semibold text-white">
                          {idx + 1}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-zinc-950">
                            {stop.city}
                          </p>
                          <p className="truncate text-xs text-slate-500">{stop.note}</p>
                        </div>
                      </div>
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200/80 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700">
                        {idx === 0 ? (
                          <Train className="h-3 w-3 text-blue-600" aria-hidden="true" />
                        ) : idx === 2 ? (
                          <Bus className="h-3 w-3 text-zinc-900" aria-hidden="true" />
                        ) : (
                          <Car className="h-3 w-3 text-slate-600" aria-hidden="true" />
                        )}
                        {stop.leg}
                      </span>
                    </div>
                  ))}
                  <p className="pt-1 text-[11px] text-slate-500">
                    Sample circuit showing flexible stops, transport modes, and active member rules.
                  </p>
                </CardContent>
              </Card>
            </ScrollFadeIn>
          </PageTransition>
        </section>

        {/* Core Pillars */}
        <section className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
          <ScrollFadeIn className="max-w-2xl space-y-2">
            <p className="text-xs font-semibold tracking-wider text-blue-600 uppercase">
              Built for Real Group Trips
            </p>
            <h2 className="text-2xl font-bold tracking-tight text-zinc-950 sm:text-3xl">
              Accurate math from first booking to final settlement
            </h2>
          </ScrollFadeIn>

          <StaggerContainer onScroll className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {CORE_CAPABILITIES.map((cap) => {
              const Icon = cap.icon;
              return (
                <StaggerItem key={cap.title} className="h-full">
                  <InteractiveCard className="h-full rounded-2xl">
                    <Card className="h-full">
                      <CardHeader>
                        <div
                          className={`mb-2 inline-flex h-10 w-10 items-center justify-center rounded-xl border ${cap.accent}`}
                        >
                          <Icon className="h-5 w-5" aria-hidden="true" />
                        </div>
                        <CardTitle>{cap.title}</CardTitle>
                      </CardHeader>
                      <CardContent>
                        <p className="text-sm leading-relaxed text-slate-600">{cap.description}</p>
                      </CardContent>
                    </Card>
                  </InteractiveCard>
                </StaggerItem>
              );
            })}
          </StaggerContainer>
        </section>
      </main>

      <footer className="border-t border-white/80 bg-white/75 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-3 px-4 py-6 text-xs text-slate-500 sm:flex-row sm:items-center sm:px-6 lg:px-8">
          <p>© 2026 TripSplit · Collaborative Travel & Expense Ledger</p>
          <div className="flex items-center gap-4">
            <Link href="/dashboard" className="hover:text-slate-900">
              Dashboard
            </Link>
            <Link href="/trips" className="hover:text-slate-900">
              Trips
            </Link>
            <Link href="/login" className="hover:text-slate-900">
              Sign In
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
