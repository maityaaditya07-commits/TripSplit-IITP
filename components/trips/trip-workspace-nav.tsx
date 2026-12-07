"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ArrowLeftRight,
  BarChart3,
  Compass,
  Map,
  Receipt,
  Scale,
  Users,
  Wifi,
  WifiOff,
} from "lucide-react";
import { useTripRealtime } from "@/hooks/use-trip-realtime";
import { cn } from "@/lib/utils";

const TRIP_TABS = [
  { key: "overview", label: "Overview", icon: Compass, ready: true },
  { key: "itinerary", label: "Itinerary", icon: Map, ready: true },
  { key: "expenses", label: "Expenses", icon: Receipt, ready: true },
  { key: "balances", label: "Balances", icon: Scale, ready: true },
  { key: "settlements", label: "Settlements", icon: ArrowLeftRight, ready: true },
  { key: "analytics", label: "Analytics", icon: BarChart3, ready: true },
  { key: "members", label: "Members", icon: Users, ready: true },
] as const;

export function TripWorkspaceNav({ tripId, isAdmin }: { tripId: string; isAdmin: boolean }) {
  const pathname = usePathname();
  const realtimeStatus = useTripRealtime({ tripId, isAdmin });

  return (
    <div className="flex flex-col gap-2 border-b border-slate-200/90 pb-3 sm:flex-row sm:items-center sm:justify-between">
      <nav
        aria-label="Trip sections"
        className="-mx-1 flex items-center gap-1 overflow-x-auto px-1 pb-1 sm:pb-0"
      >
        {TRIP_TABS.map((tab) => {
          const href = `/trips/${tripId}/${tab.key}`;
          const isActive = pathname === href || pathname.startsWith(`${href}/`);
          const Icon = tab.icon;

          return (
            <Link
              key={tab.key}
              href={href}
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors sm:text-sm",
                isActive
                  ? "bg-zinc-950 text-white shadow-[0_6px_16px_-6px_rgba(9,9,11,0.4)]"
                  : "text-slate-600 hover:bg-white/80 hover:text-zinc-950"
              )}
            >
              <Icon
                className={cn(
                  "h-3.5 w-3.5 shrink-0 transition-colors",
                  isActive ? "text-blue-400" : "text-slate-400"
                )}
                aria-hidden="true"
              />
              <span>{tab.label}</span>
              {!tab.ready ? (
                <span
                  className={cn(
                    "rounded px-1 py-0.5 text-[9px] font-semibold uppercase",
                    isActive ? "bg-white/15 text-slate-200" : "bg-slate-100 text-slate-500"
                  )}
                >
                  Soon
                </span>
              ) : null}
            </Link>
          );
        })}
      </nav>

      <div className="flex shrink-0 items-center gap-1.5 self-start text-[11px] sm:self-auto">
        {realtimeStatus === "subscribed" ? (
          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 font-medium text-emerald-700">
            <Wifi className="h-3 w-3" aria-hidden="true" />
            <span>Live sync</span>
          </span>
        ) : realtimeStatus === "error" ? (
          <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 font-medium text-amber-700">
            <WifiOff className="h-3 w-3" aria-hidden="true" />
            <span>Refresh sync</span>
          </span>
        ) : null}
      </div>
    </div>
  );
}
