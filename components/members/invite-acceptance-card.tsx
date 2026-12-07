"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Loader2,
  MapPin,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { acceptTokenInviteAction } from "@/app/invite/[token]/actions";
import { StageNotice } from "@/components/shared/stage-notice";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { InvitePreview } from "@/services/invitations.service";

export function InviteAcceptanceCard({
  rawToken,
  preview,
  authenticated,
}: {
  rawToken: string;
  preview: InvitePreview;
  authenticated: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  if (!preview.configured) {
    return (
      <Card>
        <CardHeader>
          <h1 className="text-lg font-semibold tracking-tight text-slate-900">Invitation Link</h1>
          <CardDescription>Supabase configuration required</CardDescription>
        </CardHeader>
        <CardContent>
          <StageNotice
            tone="blue"
            title="Workspace Sync Unavailable"
            description="Connect your workspace sync service to validate and accept invitations."
          />
        </CardContent>
      </Card>
    );
  }

  async function handleAccept() {
    if (busy) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await acceptTokenInviteAction(rawToken);
      if (!res.ok || !res.data?.tripId) {
        setErrorMsg(res.message);
        return;
      }
      router.push(`/trips/${res.data.tripId}/overview`);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  const isPending = preview.status === "pending";

  return (
    <Card>
      <CardHeader className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <Badge variant={isPending ? "default" : "secondary"} className="capitalize">
            {preview.status}
          </Badge>
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500">
            <ShieldCheck className="h-3.5 w-3.5 text-violet-600" aria-hidden="true" />
            <span>Single-Use Invite</span>
          </span>
        </div>

        <CardTitle className="text-xl">
          {preview.tripName ? `Join "${preview.tripName}"` : "Trip Invitation"}
        </CardTitle>
        <CardDescription>
          {isPending
            ? "Review the trip details below and accept to join the collaborative workspace."
            : preview.status === "expired"
              ? "This invitation link has expired. Ask a trip administrator for a fresh link."
              : preview.status === "accepted"
                ? "This single-use invitation has already been accepted."
                : preview.status === "revoked"
                  ? "This invitation was cancelled by a trip administrator."
                  : "This invitation link is invalid or could not be verified."}
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        {preview.tripName && preview.originName && preview.destinationName ? (
          <div className="space-y-2 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 text-xs">
            <p className="flex items-center gap-1.5 font-medium text-slate-800">
              <MapPin className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
              <span>
                {preview.originName} → {preview.destinationName}
              </span>
            </p>
            {preview.startDate && preview.endDate ? (
              <p className="flex items-center gap-1.5 text-slate-600">
                <Calendar className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                <span>
                  {preview.startDate} to {preview.endDate}
                </span>
              </p>
            ) : null}
            {preview.requiresEmailMatch ? (
              <p className="text-[11px] text-violet-700">
                This invitation is restricted to the invited verified email address.
              </p>
            ) : null}
          </div>
        ) : null}

        {errorMsg ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-900"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
        ) : null}

        {!isPending ? (
          <div className="flex items-center justify-between gap-3 pt-1">
            <div className="inline-flex items-center gap-1.5 text-xs text-slate-500">
              <XCircle className="h-4 w-4 text-slate-400" aria-hidden="true" />
              <span>Unavailable</span>
            </div>
            <Link href="/dashboard">
              <Button variant="outline" size="sm">
                Go to Dashboard
              </Button>
            </Link>
          </div>
        ) : !authenticated ? (
          <div className="space-y-3 pt-1">
            <p className="text-xs text-slate-600">
              Sign in or create an account first so your membership and join timestamp are recorded
              accurately.
            </p>
            <div className="flex flex-wrap gap-2.5">
              <Link
                href={`/login?next=${encodeURIComponent(`/invite/${rawToken}`)}`}
                className="flex-1"
              >
                <Button className="w-full">Sign In to Join</Button>
              </Link>
              <Link
                href={`/signup?next=${encodeURIComponent(`/invite/${rawToken}`)}`}
                className="flex-1"
              >
                <Button variant="outline" className="w-full">
                  Create Account
                </Button>
              </Link>
            </div>
          </div>
        ) : (
          <Button type="button" className="w-full gap-2" disabled={busy} onClick={handleAccept}>
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            )}
            <span>Accept Invitation & Join Trip</span>
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
