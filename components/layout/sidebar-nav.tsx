"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowUpRight, ShieldCheck } from "lucide-react";
import { BrandLogo } from "@/components/shared/brand-logo";
import { NavIcon } from "@/components/layout/nav-icon";
import { WORKSPACE_NAV_ITEMS } from "@/lib/constants/navigation";
import { cn } from "@/lib/utils";

export function SidebarNav({
  onNavigate,
  className,
}: {
  onNavigate?: () => void;
  className?: string;
}) {
  const pathname = usePathname();

  return (
    <aside
      aria-label="Primary workspace navigation"
      className={cn(
        "flex h-full w-64 flex-col border-r border-white/10 bg-[var(--sidebar)] text-[var(--sidebar-foreground)]",
        className
      )}
    >
      <div className="flex h-16 shrink-0 items-center border-b border-white/10 px-5">
        <BrandLogo variant="dark" href="/dashboard" />
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-5">
        <p className="mb-2 px-3 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
          Workspace
        </p>
        <nav className="space-y-1">
          {WORKSPACE_NAV_ITEMS.map((item) => {
            const isActive =
              item.href === "/trips"
                ? pathname === "/trips" ||
                  (pathname.startsWith("/trips/") && pathname !== "/trips/new")
                : pathname === item.href || pathname.startsWith(`${item.href}/`);

            return (
              <Link
                key={item.id}
                href={item.href}
                onClick={onNavigate}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "group relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
                  isActive
                    ? "bg-[var(--sidebar-elevated)] text-white shadow-xs"
                    : "text-slate-300 hover:bg-white/5 hover:text-white"
                )}
              >
                {isActive ? (
                  <span
                    className="absolute top-2 bottom-2 left-0 w-1 rounded-r-full bg-[var(--brand-blue)] shadow-[0_0_12px_rgba(0,122,255,0.7)]"
                    aria-hidden="true"
                  />
                ) : null}
                <NavIcon
                  icon={item.icon}
                  className={cn(
                    "h-4 w-4 shrink-0 transition-colors",
                    isActive
                      ? "text-[var(--brand-blue)]"
                      : "text-slate-400 group-hover:text-slate-200"
                  )}
                />
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="mt-8 rounded-2xl border border-white/10 bg-white/[0.04] p-3.5 backdrop-blur-md">
          <div className="flex items-center gap-2 text-xs font-semibold text-white">
            <ShieldCheck className="h-4 w-4 shrink-0 text-blue-400" aria-hidden="true" />
            <span>Protected Trip Ledger</span>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
            Synced itineraries, private member splits, and clear group settlements.
          </p>
        </div>
      </div>

      <div className="shrink-0 border-t border-white/10 p-3">
        <Link
          href="/"
          onClick={onNavigate}
          className="flex items-center justify-between rounded-lg px-3 py-2 text-xs font-medium text-slate-300 transition-colors hover:bg-white/5 hover:text-white"
        >
          <span>Public Overview</span>
          <ArrowUpRight className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
        </Link>
      </div>
    </aside>
  );
}
