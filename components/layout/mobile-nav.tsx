"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { BrandLogo } from "@/components/shared/brand-logo";
import { NavIcon } from "@/components/layout/nav-icon";
import { SidebarNav } from "@/components/layout/sidebar-nav";
import { WORKSPACE_NAV_ITEMS } from "@/lib/constants/navigation";
import { cn } from "@/lib/utils";

export function MobileNavigation({ headerActions }: { headerActions: React.ReactNode }) {
  const pathname = usePathname();
  const [openForPathname, setOpenForPathname] = React.useState<string | null>(null);
  const drawerOpen = openForPathname === pathname;
  const prefersReduced = useReducedMotion();

  React.useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpenForPathname(null);
    }
    if (drawerOpen) {
      document.addEventListener("keydown", onKeyDown);
      document.body.style.overflow = "hidden";
    }
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = "";
    };
  }, [drawerOpen]);

  return (
    <>
      {/* Sticky Top Bar for Mobile & Tablet (< lg) */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-2 border-b border-white/80 bg-white/75 px-3 backdrop-blur-xl sm:h-16 sm:px-6 lg:hidden">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setOpenForPathname(pathname)}
            aria-label="Open navigation menu"
            aria-expanded={drawerOpen}
            className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-slate-200/80 bg-white/80 text-zinc-900 transition-colors hover:bg-white"
          >
            <Menu className="h-4 w-4" aria-hidden="true" />
          </button>
          <BrandLogo variant="light" href="/dashboard" className="min-w-0" />
        </div>
        {headerActions}
      </header>

      {/* Slide-over Navigation Drawer */}
      <AnimatePresence>
        {drawerOpen ? (
          <div
            className="fixed inset-0 z-50 lg:hidden"
            role="dialog"
            aria-modal="true"
            aria-label="Workspace navigation"
          >
            <motion.div
              initial={prefersReduced ? { opacity: 1 } : { opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={prefersReduced ? { opacity: 0 } : { opacity: 0 }}
              transition={{ duration: prefersReduced ? 0.05 : 0.18 }}
              className="fixed inset-0 bg-slate-950/60 backdrop-blur-[1px]"
              onClick={() => setOpenForPathname(null)}
            />
            <motion.div
              initial={prefersReduced ? { x: 0 } : { x: "-100%" }}
              animate={{ x: 0 }}
              exit={prefersReduced ? { x: 0 } : { x: "-100%" }}
              transition={{ duration: prefersReduced ? 0.05 : 0.22, ease: [0.22, 1, 0.36, 1] }}
              className="relative z-10 flex h-full w-64 max-w-[82vw]"
            >
              <SidebarNav onNavigate={() => setOpenForPathname(null)} className="w-full" />
              <button
                type="button"
                onClick={() => setOpenForPathname(null)}
                aria-label="Close navigation menu"
                className="absolute top-3.5 right-3 inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg bg-white/10 text-white hover:bg-white/20"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </motion.div>
          </div>
        ) : null}
      </AnimatePresence>

      {/* Bottom Floating Liquid Glass Pill Dock for Mobile (< md) */}
      <nav
        aria-label="Mobile quick navigation"
        className="pointer-events-none fixed inset-x-3 bottom-3 z-40 flex justify-center md:hidden"
      >
        <div className="liquid-glass-pill pointer-events-auto grid w-full max-w-md grid-cols-4 gap-1 rounded-full p-1.5">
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
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "relative flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-full px-2 py-1 text-[11px] font-medium transition-colors duration-200",
                  isActive ? "text-white" : "text-slate-600 hover:text-zinc-950"
                )}
              >
                {isActive ? (
                  <motion.span
                    layoutId="mobile-liquid-pill"
                    transition={
                      prefersReduced
                        ? { duration: 0.05 }
                        : { type: "spring", stiffness: 420, damping: 34 }
                    }
                    className="absolute inset-0 rounded-full bg-zinc-950 shadow-[0_6px_16px_-4px_rgba(0,122,255,0.45)] ring-1 ring-white/15"
                    aria-hidden="true"
                  />
                ) : null}
                <NavIcon
                  icon={item.icon}
                  className={cn(
                    "relative z-10 h-4 w-4 shrink-0 transition-transform duration-200",
                    isActive ? "scale-105 text-blue-400" : "text-slate-500"
                  )}
                />
                <span className="relative z-10 max-w-full truncate">
                  {item.id === "new-trip" ? "New" : item.id === "profile" ? "Profile" : item.label}
                </span>
              </Link>
            );
          })}
        </div>
      </nav>
    </>
  );
}
