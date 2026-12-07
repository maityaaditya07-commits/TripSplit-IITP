"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2, Mail, MapPin } from "lucide-react";
import { acceptEmailInviteAction } from "@/app/(dashboard)/trips/actions";
import { useToast } from "@/components/shared/toast-provider";
import { Button } from "@/components/ui/button";
import type { PendingInviteCard } from "@/services/trips.service";

export function PendingInvitesList({ invites }: { invites: ReadonlyArray<PendingInviteCard> }) {
  const router = useRouter();
  const { pushToast } = useToast();
  const [acceptingId, setAcceptingId] = React.useState<string | null>(null);

  if (invites.length === 0) {
    return null;
  }

  async function handleAccept(inviteId: string) {
    if (acceptingId) return;
    setAcceptingId(inviteId);
    try {
      const res = await acceptEmailInviteAction(inviteId);
      if (!res.ok || !res.data?.tripId) {
        pushToast("error", res.message);
        return;
      }
      pushToast("success", res.message);
      router.push(`/trips/${res.data.tripId}/overview`);
      router.refresh();
    } finally {
      setAcceptingId(null);
    }
  }

  return (
    <div className="space-y-3 rounded-2xl border border-blue-200/80 bg-blue-50/55 p-4 backdrop-blur-md sm:p-5">
      <div className="flex items-center gap-2">
        <Mail className="h-4 w-4 text-blue-600" aria-hidden="true" />
        <h2 className="text-sm font-semibold text-zinc-950">
          Pending Trip Invitations ({invites.length})
        </h2>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {invites.map((invite) => {
          const busy = acceptingId === invite.inviteId;
          return (
            <div
              key={invite.inviteId}
              className="flex flex-col justify-between gap-3 rounded-2xl border border-white/85 bg-white/85 p-3.5 shadow-xs backdrop-blur-sm sm:flex-row sm:items-center"
            >
              <div className="min-w-0 space-y-1">
                <p className="truncate text-sm font-semibold text-zinc-950">{invite.tripName}</p>
                <p className="flex items-center gap-1 truncate text-xs text-slate-600">
                  <MapPin className="h-3 w-3 shrink-0 text-blue-600" aria-hidden="true" />
                  <span className="truncate">
                    {invite.originName} → {invite.destinationName}
                  </span>
                </p>
                <p className="text-[11px] text-slate-500">
                  Invited by <span className="font-medium">{invite.invitedByName}</span>
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="violet"
                disabled={busy}
                onClick={() => handleAccept(invite.inviteId)}
                className="shrink-0 gap-1.5"
              >
                {busy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>Accept & Join</span>
              </Button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
