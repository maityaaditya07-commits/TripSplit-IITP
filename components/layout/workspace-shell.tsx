import * as React from "react";
import { Suspense } from "react";
import { HeaderActions } from "@/components/layout/header-actions";
import { MobileNavigation } from "@/components/layout/mobile-nav";
import { ServerHeaderActions } from "@/components/layout/server-header-actions";
import { SidebarNav } from "@/components/layout/sidebar-nav";
import { SurfTransition } from "@/components/motion/primitives";

export function WorkspaceShell({
  children,
  contextLabel = "TripSplit Workspace",
}: {
  children: React.ReactNode;
  contextLabel?: string;
}) {
  const headerActionsSlot = (
    <Suspense fallback={<HeaderActions />}>
      <ServerHeaderActions />
    </Suspense>
  );

  return (
    <div className="flex min-h-screen w-full bg-[var(--background)] text-[var(--foreground)]">
      {/* Persistent Dark Navy Desktop Sidebar */}
      <div className="hidden lg:block lg:w-64 lg:shrink-0">
        <div className="sticky top-0 h-screen">
          <SidebarNav />
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile & Tablet Navigation */}
        <MobileNavigation headerActions={headerActionsSlot} />

        {/* Desktop Contextual Header */}
        <header className="sticky top-0 z-20 hidden h-16 items-center justify-between gap-4 border-b border-white/80 bg-white/75 px-8 backdrop-blur-xl lg:flex">
          <div className="flex min-w-0 items-center gap-2.5 text-sm">
            <span
              className="inline-block h-2 w-2 rounded-full bg-blue-600 shadow-[0_0_8px_rgba(37,99,235,0.65)]"
              aria-hidden="true"
            />
            <span className="truncate font-medium text-zinc-900">{contextLabel}</span>
          </div>
          {headerActionsSlot}
        </header>

        <main
          id="main-content"
          className="mx-auto w-full max-w-7xl flex-1 px-4 pt-5 pb-28 sm:px-6 sm:pt-7 md:pb-10 lg:px-8"
        >
          <SurfTransition>{children}</SurfTransition>
        </main>
      </div>
    </div>
  );
}
