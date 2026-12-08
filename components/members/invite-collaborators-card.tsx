"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, Link2, Loader2, Mail, UserPlus } from "lucide-react";
import { createTripInviteAction } from "@/app/(dashboard)/trips/actions";
import { useToast } from "@/components/shared/toast-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

export function InviteCollaboratorsCard({
  tripId,
  tripName,
}: {
  tripId: string;
  tripName: string;
}) {
  const router = useRouter();
  const { pushToast } = useToast();

  const [inviteEmail, setInviteEmail] = React.useState("");
  const [expiresInHours, setExpiresInHours] = React.useState(168);
  const [creatingInvite, setCreatingInvite] = React.useState(false);
  const [generatedInvite, setGeneratedInvite] = React.useState<{
    url: string;
    invitedEmail?: string;
    emailSent?: boolean;
    emailNote?: string;
  } | null>(null);
  const [copiedLink, setCopiedLink] = React.useState(false);

  async function handleCreateInvite(e: React.FormEvent) {
    e.preventDefault();
    if (creatingInvite) return;
    setCreatingInvite(true);
    setCopiedLink(false);
    try {
      const res = await createTripInviteAction({
        tripId,
        inviteEmail: inviteEmail.trim() || undefined,
        expiresInHours,
      });
      if (!res.ok || !res.data?.inviteUrl) {
        pushToast("error", res.message);
        return;
      }
      setGeneratedInvite({
        url: res.data.inviteUrl,
        invitedEmail: res.data.invitedEmail,
        emailSent: res.data.emailSent,
        emailNote: res.data.emailNote,
      });
      setInviteEmail("");
      pushToast("success", res.message);
      router.refresh();
    } finally {
      setCreatingInvite(false);
    }
  }

  async function handleCopyLink() {
    if (!generatedInvite?.url) return;
    try {
      await navigator.clipboard.writeText(generatedInvite.url);
      setCopiedLink(true);
      pushToast("success", "Invitation link copied to clipboard.");
      window.setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      pushToast("error", "Copy failed. Please copy the link manually.");
    }
  }

  return (
    <Card className="min-w-0 lg:col-span-5">
      <CardHeader>
        <CardTitle className="inline-flex items-center gap-2">
          <UserPlus className="h-4 w-4 text-blue-600" aria-hidden="true" />
          <span>Invite Collaborators</span>
        </CardTitle>
        <CardDescription>
          Enter your friend&apos;s email to send a pending invite—they will only be added to the
          trip once they accept.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <form onSubmit={handleCreateInvite} className="space-y-3.5">
          <div className="space-y-1.5">
            <label htmlFor="invite-email" className="text-xs font-medium text-slate-700">
              Friend&apos;s Email (Optional)
            </label>
            <Input
              id="invite-email"
              type="email"
              placeholder="friend@example.com (leave blank for shareable link)"
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              disabled={creatingInvite}
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="invite-expiry" className="text-xs font-medium text-slate-700">
              Link Expiration
            </label>
            <select
              id="invite-expiry"
              value={expiresInHours}
              onChange={(e) => setExpiresInHours(Number(e.target.value))}
              disabled={creatingInvite}
              className="flex h-10 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800"
            >
              <option value={24}>24 hours</option>
              <option value={72}>3 days</option>
              <option value={168}>7 days (Recommended)</option>
              <option value={336}>14 days</option>
              <option value={720}>30 days</option>
            </select>
          </div>

          <Button type="submit" className="w-full gap-1.5" disabled={creatingInvite}>
            {creatingInvite ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Link2 className="h-4 w-4" aria-hidden="true" />
            )}
            <span>Generate Secure Invite Link</span>
          </Button>
        </form>

        {generatedInvite ? (
          <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
            <p className="text-xs font-semibold text-emerald-900">
              {generatedInvite.emailSent
                ? `Invitation Email Sent to ${generatedInvite.invitedEmail}`
                : "Single-Use Invitation Link Ready"}
            </p>
            <p className="text-[11px] text-emerald-800">
              {generatedInvite.emailSent
                ? "Your friend will stay pending until they open the email and accept."
                : "Copy this link now—TripSplit does not store plaintext tokens and cannot display it again."}
            </p>
            <div className="flex items-center gap-2">
              <Input
                readOnly
                value={generatedInvite.url}
                aria-label="Generated invitation link"
                className="h-9 bg-white font-mono text-xs"
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleCopyLink}
                className="shrink-0 gap-1"
              >
                {copiedLink ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{copiedLink ? "Copied" : "Copy"}</span>
              </Button>
            </div>
            {generatedInvite.invitedEmail && !generatedInvite.emailSent ? (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-emerald-200/70 pt-2">
                <span className="text-[11px] text-emerald-900/90">{generatedInvite.emailNote}</span>
                <a
                  href={`mailto:${encodeURIComponent(generatedInvite.invitedEmail)}?subject=${encodeURIComponent(`Join "${tripName}" on TripSplit`)}&body=${encodeURIComponent(`Hey! Join our trip "${tripName}" on TripSplit using this invite link (you won't be added until you accept):\n\n${generatedInvite.url}`)}`}
                >
                  <Button type="button" size="sm" className="gap-1.5">
                    <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Send Email</span>
                  </Button>
                </a>
              </div>
            ) : null}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
