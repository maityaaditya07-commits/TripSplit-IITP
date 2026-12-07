"use client";

import * as React from "react";
import Link from "next/link";
import { Bell, ChevronDown, LogIn, LogOut, Plus, Settings, Sparkles, User } from "lucide-react";
import { signOutAction } from "@/app/(auth)/actions";
import { DropdownMotion } from "@/components/motion/primitives";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";

export interface HeaderUserSummary {
  authenticated: boolean;
  displayName: string;
  subtitle: string;
  initials: string;
}

const DEFAULT_USER_SUMMARY: HeaderUserSummary = {
  authenticated: false,
  displayName: "Workspace Guest",
  subtitle: "Sign in to sync trips",
  initials: "TS",
};

export function HeaderActions({ user = DEFAULT_USER_SUMMARY }: { user?: HeaderUserSummary }) {
  const [notifOpen, setNotifOpen] = React.useState(false);
  const [profileOpen, setProfileOpen] = React.useState(false);

  const notifRef = React.useRef<HTMLDivElement>(null);
  const profileRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    function handleOutside(event: MouseEvent) {
      if (notifRef.current && !notifRef.current.contains(event.target as Node)) {
        setNotifOpen(false);
      }
      if (profileRef.current && !profileRef.current.contains(event.target as Node)) {
        setProfileOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setNotifOpen(false);
        setProfileOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  return (
    <div className="flex items-center gap-1.5 sm:gap-2.5">
      <Link href="/trips/new" className="hidden sm:inline-flex">
        <Button size="sm" className="gap-1.5">
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>New Trip</span>
        </Button>
      </Link>

      {/* Notifications Dropdown */}
      <div className="relative" ref={notifRef}>
        <Button
          variant="outline"
          size="icon"
          aria-label="Notifications"
          aria-expanded={notifOpen}
          aria-haspopup="menu"
          onClick={() => {
            setNotifOpen((prev) => !prev);
            setProfileOpen(false);
          }}
          className="relative h-9 w-9 border-slate-200/80 bg-white/80 backdrop-blur-md hover:bg-white"
        >
          <Bell className="h-4 w-4 text-slate-600" aria-hidden="true" />
          <span
            className="absolute top-2 right-2 h-2 w-2 rounded-full bg-[var(--brand-blue)] ring-2 ring-white"
            aria-hidden="true"
          />
        </Button>

        <DropdownMotion
          open={notifOpen}
          className="liquid-glass absolute right-0 z-50 mt-2 w-72 max-w-[calc(100vw-2rem)] origin-top-right rounded-2xl p-3"
        >
          <div role="menu" aria-label="Notifications menu">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <span className="text-xs font-semibold text-zinc-950">Notifications</span>
              <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-medium text-blue-700">
                Live
              </span>
            </div>
            <div className="py-5 text-center">
              <Sparkles className="mx-auto mb-2 h-5 w-5 text-slate-400" aria-hidden="true" />
              <p className="text-xs font-medium text-slate-800">No trip alerts yet</p>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                Trip invites, expense additions, and settlement confirmations will appear here.
              </p>
            </div>
          </div>
        </DropdownMotion>
      </div>

      {/* Profile Menu Dropdown */}
      <div className="relative" ref={profileRef}>
        <button
          type="button"
          aria-label="Account menu"
          aria-expanded={profileOpen}
          aria-haspopup="menu"
          onClick={() => {
            setProfileOpen((prev) => !prev);
            setNotifOpen(false);
          }}
          className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-xl border border-slate-200/80 bg-white/80 px-2 text-left text-sm backdrop-blur-md transition-colors hover:bg-white"
        >
          <Avatar initials={user.initials} size="sm" />
          <span className="hidden max-w-28 truncate text-xs font-medium text-slate-700 md:inline">
            {user.displayName}
          </span>
          <ChevronDown className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
        </button>

        <DropdownMotion
          open={profileOpen}
          className="liquid-glass absolute right-0 z-50 mt-2 w-56 max-w-[calc(100vw-2rem)] origin-top-right rounded-2xl p-1.5"
        >
          <div role="menu" aria-label="Account menu">
            <div className="border-b border-slate-100 px-2.5 py-2">
              <p className="truncate text-xs font-semibold text-slate-900">{user.displayName}</p>
              <p className="truncate text-[11px] text-slate-500">{user.subtitle}</p>
            </div>
            <div className="mt-1 space-y-0.5">
              <Link
                href="/profile"
                role="menuitem"
                onClick={() => setProfileOpen(false)}
                className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                <User className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                <span>Profile & Preferences</span>
              </Link>
              <Link
                href="/trips"
                role="menuitem"
                onClick={() => setProfileOpen(false)}
                className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                <Settings className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                <span>My Trips</span>
              </Link>
              {user.authenticated ? (
                <form action={signOutAction}>
                  <button
                    type="submit"
                    role="menuitem"
                    className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-red-600 hover:bg-red-50"
                  >
                    <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Sign Out</span>
                  </button>
                </form>
              ) : (
                <Link
                  href="/login"
                  role="menuitem"
                  onClick={() => setProfileOpen(false)}
                  className="flex items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-medium text-blue-700 hover:bg-blue-50"
                >
                  <LogIn className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                  <span>Sign In</span>
                </Link>
              )}
            </div>
          </div>
        </DropdownMotion>
      </div>
    </div>
  );
}
