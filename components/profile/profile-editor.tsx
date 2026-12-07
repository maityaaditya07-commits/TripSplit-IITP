"use client";

import * as React from "react";
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  LogOut,
  Mail,
  Phone,
  ShieldCheck,
  UserCheck,
} from "lucide-react";
import { signOutAction, updateProfileAction } from "@/app/(auth)/actions";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

function computeInitials(name: string, email: string): string {
  const source = name.trim() || email.trim() || "TripSplit";
  const parts = source.split(/[\s@]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]?.[0] ?? ""}${parts[1]?.[0] ?? ""}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

function formatProviderLabel(provider: string): string {
  const normalized = provider.trim().toLowerCase();
  if (normalized === "google") return "Google";
  if (normalized === "email") return "Email & Password";
  if (normalized === "phone") return "Mobile OTP";
  return provider.charAt(0).toUpperCase() + provider.slice(1);
}

export function ProfileEditor({
  initialFullName,
  email,
  phone,
  providers,
}: {
  initialFullName: string;
  email: string;
  phone: string;
  providers: string[];
}) {
  const [fullName, setFullName] = React.useState(initialFullName);
  const [saving, setSaving] = React.useState(false);
  const [status, setStatus] = React.useState<{ type: "success" | "error"; text: string } | null>(
    null
  );

  const liveInitials = React.useMemo(() => computeInitials(fullName, email), [fullName, email]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setStatus(null);
    try {
      const res = await updateProfileAction({ fullName });
      setStatus({
        type: res.ok ? "success" : "error",
        text: res.message,
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Live Avatar Preview Strip */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200/75 bg-white/75 p-4 backdrop-blur-md">
        <div className="flex min-w-0 items-center gap-3.5">
          <Avatar
            initials={liveInitials}
            size="lg"
            className="h-12 w-12 bg-zinc-950 text-base text-white ring-2 ring-blue-500/35"
          />
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-zinc-950">
              {fullName.trim() || "TripSplit Traveler"}
            </p>
            <p className="truncate text-xs text-slate-500">
              Shown to members across itineraries, expenses, and repayments
            </p>
          </div>
        </div>
        <Badge variant="default" className="gap-1">
          <UserCheck className="h-3 w-3" aria-hidden="true" />
          <span>Active Account</span>
        </Badge>
      </div>

      {/* Display Name Form */}
      <form onSubmit={onSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <label htmlFor="profile-full-name" className="text-xs font-semibold text-zinc-900">
            Display Name
          </label>
          <div className="flex flex-col gap-2.5 sm:flex-row">
            <Input
              id="profile-full-name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              disabled={saving}
              minLength={2}
              maxLength={80}
              placeholder="Your name as shown to trip members"
              className="flex-1"
            />
            <Button type="submit" disabled={saving || fullName.trim().length < 2}>
              {saving ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Saving...</span>
                </>
              ) : (
                <span>Save Name</span>
              )}
            </Button>
          </div>
        </div>

        {status ? (
          <div
            role={status.type === "error" ? "alert" : "status"}
            className={cn(
              "flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium",
              status.type === "error"
                ? "border-red-200 bg-red-50/90 text-red-900"
                : "border-emerald-200 bg-emerald-50/90 text-emerald-900"
            )}
          >
            {status.type === "error" ? (
              <AlertCircle className="h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
            )}
            <span>{status.text}</span>
          </div>
        ) : null}
      </form>

      {/* Contact & Sign-In Identity Tiles */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-2xl border border-slate-200/75 bg-white/75 p-3.5 backdrop-blur-sm">
          <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
            <Mail className="h-3 w-3 text-blue-600" aria-hidden="true" />
            <span>Email Address</span>
          </span>
          <p className="mt-1 truncate text-sm font-medium text-zinc-950">
            {email || "Not connected"}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/75 bg-white/75 p-3.5 backdrop-blur-sm">
          <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
            <Phone className="h-3 w-3 text-blue-600" aria-hidden="true" />
            <span>Mobile Number</span>
          </span>
          <p className="mt-1 truncate font-mono text-sm font-medium text-zinc-950">
            {phone || "Not linked"}
          </p>
        </div>
      </div>

      {providers.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200/70 bg-white/60 px-3.5 py-2.5 text-xs">
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-600">
            <ShieldCheck className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
            <span>Linked Sign-In Methods</span>
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {providers.map((provider) => (
              <Badge key={provider} variant="secondary" className="text-[11px]">
                {formatProviderLabel(provider)}
              </Badge>
            ))}
          </div>
        </div>
      ) : null}

      <form action={signOutAction} className="border-t border-slate-200/70 pt-4">
        <Button type="submit" variant="outline" size="sm" className="gap-1.5">
          <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Sign Out of Device</span>
        </Button>
      </form>
    </div>
  );
}
