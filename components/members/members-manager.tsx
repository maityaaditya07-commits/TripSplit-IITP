"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  Check,
  Copy,
  Crown,
  History,
  Link2,
  Loader2,
  LogOut,
  Mail,
  RotateCcw,
  Shield,
  Trash2,
  UserMinus,
  UserPlus,
} from "lucide-react";
import {
  createTripInviteAction,
  leaveOrRemoveMemberAction,
  rejoinTripMemberAction,
  revokeTripInviteAction,
  setMemberRoleAction,
  transferTripOwnershipAction,
} from "@/app/(dashboard)/trips/actions";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { useToast } from "@/components/shared/toast-provider";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { TripMemberItem, TripMembersWorkspaceData } from "@/services/members.service";
import type { MemberRole } from "@/types";

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]?.[0] ?? ""}${parts[1]?.[0] ?? ""}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase() || "TM";
}

type ConfirmActionState =
  | { kind: "leave-self" }
  | { kind: "remove-member"; member: TripMemberItem }
  | { kind: "revoke-invite"; inviteId: string }
  | { kind: "transfer-ownership"; member: TripMemberItem }
  | null;

export function MembersManager({ data }: { data: TripMembersWorkspaceData }) {
  const router = useRouter();
  const { pushToast } = useToast();

  const isAdmin = data.currentUserRole === "admin" && data.currentUserStatus === "active";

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
  const [busyUserId, setBusyUserId] = React.useState<string | null>(null);
  const [confirmState, setConfirmState] = React.useState<ConfirmActionState>(null);
  const [confirmBusy, setConfirmBusy] = React.useState(false);

  async function handleCreateInvite(e: React.FormEvent) {
    e.preventDefault();
    if (!isAdmin || creatingInvite) return;
    setCreatingInvite(true);
    setCopiedLink(false);
    try {
      const res = await createTripInviteAction({
        tripId: data.tripId,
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

  async function handleRoleChange(member: TripMemberItem, nextRole: MemberRole) {
    if (busyUserId) return;
    setBusyUserId(member.userId);
    try {
      const res = await setMemberRoleAction({
        tripId: data.tripId,
        targetUserId: member.userId,
        role: nextRole,
      });
      pushToast(res.ok ? "success" : "error", res.message);
      if (res.ok) router.refresh();
    } finally {
      setBusyUserId(null);
    }
  }

  async function handleRejoin(member: TripMemberItem) {
    if (busyUserId) return;
    setBusyUserId(member.userId);
    try {
      const res = await rejoinTripMemberAction({
        tripId: data.tripId,
        targetUserId: member.userId,
      });
      pushToast(res.ok ? "success" : "error", res.message);
      if (res.ok) router.refresh();
    } finally {
      setBusyUserId(null);
    }
  }

  async function handleConfirmAction() {
    if (!confirmState || confirmBusy) return;
    setConfirmBusy(true);
    try {
      if (confirmState.kind === "leave-self") {
        const res = await leaveOrRemoveMemberAction({ tripId: data.tripId });
        pushToast(res.ok ? "success" : "error", res.message);
        setConfirmState(null);
        if (res.ok) {
          router.push("/trips");
          router.refresh();
        }
        return;
      }

      if (confirmState.kind === "remove-member") {
        const res = await leaveOrRemoveMemberAction({
          tripId: data.tripId,
          targetUserId: confirmState.member.userId,
          reason: "Removed by trip administrator",
        });
        pushToast(res.ok ? "success" : "error", res.message);
        setConfirmState(null);
        if (res.ok) router.refresh();
        return;
      }

      if (confirmState.kind === "revoke-invite") {
        const res = await revokeTripInviteAction({
          tripId: data.tripId,
          inviteId: confirmState.inviteId,
        });
        pushToast(res.ok ? "success" : "error", res.message);
        setConfirmState(null);
        if (res.ok) router.refresh();
        return;
      }

      if (confirmState.kind === "transfer-ownership") {
        const res = await transferTripOwnershipAction({
          tripId: data.tripId,
          newOwnerId: confirmState.member.userId,
        });
        pushToast(res.ok ? "success" : "error", res.message);
        setConfirmState(null);
        if (res.ok) router.refresh();
      }
    } finally {
      setConfirmBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Member Directory & Historical Membership Periods */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Trip Members ({data.members.length})</CardTitle>
            <CardDescription>
              Historical membership periods are preserved so late joiners and early departures are
              settled fairly.
            </CardDescription>
          </div>
          {!data.isCurrentUserOwner && data.currentUserStatus === "active" ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5 self-start text-red-600 hover:bg-red-50 sm:self-auto"
              onClick={() => setConfirmState({ kind: "leave-self" })}
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Leave Trip</span>
            </Button>
          ) : null}
        </CardHeader>

        <CardContent className="space-y-4">
          {data.members.map((member) => {
            const isSelf = member.userId === data.currentUserId;
            const busy = busyUserId === member.userId;

            return (
              <div
                key={member.id}
                className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-4"
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 items-center gap-3">
                    <Avatar initials={getInitials(member.fullName)} />
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="truncate text-sm font-semibold text-slate-900">
                          {member.fullName}
                          {isSelf ? (
                            <span className="ml-1.5 text-xs font-normal text-slate-500">(You)</span>
                          ) : null}
                        </p>
                        {member.isOwner ? (
                          <Badge variant="navy" className="gap-1">
                            <Crown className="h-3 w-3 text-blue-400" aria-hidden="true" />
                            <span>Owner</span>
                          </Badge>
                        ) : member.role === "admin" ? (
                          <Badge variant="violet" className="gap-1">
                            <Shield className="h-3 w-3" aria-hidden="true" />
                            <span>Admin</span>
                          </Badge>
                        ) : (
                          <Badge variant="outline">Member</Badge>
                        )}
                        <Badge variant={member.status === "active" ? "success" : "secondary"}>
                          {member.status === "active" ? "Active" : "Departed"}
                        </Badge>
                      </div>
                      <p className="text-xs text-slate-500">
                        First joined {formatDateTime(member.joinedAt)}
                      </p>
                    </div>
                  </div>

                  {isAdmin && !member.isOwner ? (
                    <div className="flex flex-wrap items-center gap-2">
                      {member.status === "active" ? (
                        <>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={busy}
                            onClick={() =>
                              handleRoleChange(member, member.role === "admin" ? "member" : "admin")
                            }
                          >
                            {busy ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                            ) : null}
                            <span>{member.role === "admin" ? "Make Member" : "Make Admin"}</span>
                          </Button>
                          {data.isCurrentUserOwner && data.tripStatus !== "archived" && !isSelf ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={busy}
                              className="gap-1 border-violet-200 text-violet-800 hover:bg-violet-50"
                              onClick={() =>
                                setConfirmState({ kind: "transfer-ownership", member })
                              }
                            >
                              <Crown className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                              <span>Make Owner</span>
                            </Button>
                          ) : null}
                          {!isSelf ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={busy}
                              className="gap-1 text-red-600 hover:bg-red-50"
                              onClick={() => setConfirmState({ kind: "remove-member", member })}
                            >
                              <UserMinus className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Remove</span>
                            </Button>
                          ) : null}
                        </>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          className="gap-1.5"
                          onClick={() => handleRejoin(member)}
                        >
                          {busy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          <span>Reactivate (New Period)</span>
                        </Button>
                      )}
                    </div>
                  ) : null}
                </div>

                {/* Membership Periods Timeline */}
                {member.periods.length > 0 ? (
                  <div className="mt-3 border-t border-slate-200/70 pt-2.5">
                    <p className="mb-1.5 inline-flex items-center gap-1 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
                      <History className="h-3 w-3" aria-hidden="true" />
                      <span>Membership Periods ({member.periods.length})</span>
                    </p>
                    <ul className="space-y-1 text-xs text-slate-600">
                      {member.periods.map((period, idx) => (
                        <li
                          key={period.id}
                          className="flex flex-wrap items-center gap-x-2 gap-y-0.5"
                        >
                          <span className="font-mono text-[11px] text-slate-400">#{idx + 1}</span>
                          <span>Joined {formatDateTime(period.joinedAt)}</span>
                          <span aria-hidden="true">→</span>
                          <span>
                            {period.leftAt
                              ? `Left ${formatDateTime(period.leftAt)}`
                              : "Active (current)"}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            );
          })}
        </CardContent>
      </Card>

      {/* Admin Invitation Controls */}
      {isAdmin ? (
        <div className="grid gap-6 lg:grid-cols-12">
          <Card className="min-w-0 lg:col-span-5">
            <CardHeader>
              <CardTitle className="inline-flex items-center gap-2">
                <UserPlus className="h-4 w-4 text-blue-600" aria-hidden="true" />
                <span>Invite Collaborators</span>
              </CardTitle>
              <CardDescription>
                Enter your friend&apos;s email to send a pending invite—they will only be added to
                the trip once they accept.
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
                      <span className="text-[11px] text-emerald-900/90">
                        {generatedInvite.emailNote}
                      </span>
                      <a
                        href={`mailto:${encodeURIComponent(generatedInvite.invitedEmail)}?subject=${encodeURIComponent(`Join "${data.tripName}" on TripSplit`)}&body=${encodeURIComponent(`Hey! Join our trip "${data.tripName}" on TripSplit using this invite link (you won't be added until you accept):\n\n${generatedInvite.url}`)}`}
                      >
                        <Button type="button" size="sm" variant="outline" className="gap-1.5">
                          <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Send via Email App</span>
                        </Button>
                      </a>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </CardContent>
          </Card>

          <Card className="min-w-0 lg:col-span-7">
            <CardHeader>
              <CardTitle>Invitation History ({data.invites.length})</CardTitle>
              <CardDescription>
                Pending links can be revoked by any active Trip Admin before acceptance.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {data.invites.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center text-xs text-slate-500">
                  No invitations generated yet. Create a secure link to invite your group.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {data.invites.map((invite) => (
                    <div
                      key={invite.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-100 bg-slate-50/60 px-3.5 py-2.5"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-xs font-semibold text-slate-800">
                            {invite.inviteEmail ?? "Shareable single-use link"}
                          </span>
                          <Badge
                            variant={
                              invite.status === "pending"
                                ? "default"
                                : invite.status === "accepted"
                                  ? "success"
                                  : "secondary"
                            }
                          >
                            {invite.status}
                          </Badge>
                        </div>
                        <p className="text-[11px] text-slate-500">
                          Expires {formatDateTime(invite.expiresAt)}
                        </p>
                      </div>

                      {invite.status === "pending" ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="gap-1 text-red-600 hover:bg-red-50"
                          onClick={() =>
                            setConfirmState({ kind: "revoke-invite", inviteId: invite.id })
                          }
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Revoke</span>
                        </Button>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}

      <ConfirmDialog
        open={confirmState !== null}
        title={
          confirmState?.kind === "leave-self"
            ? "Leave this trip?"
            : confirmState?.kind === "remove-member"
              ? `Remove ${confirmState.member.fullName}?`
              : confirmState?.kind === "transfer-ownership"
                ? `Transfer ownership to ${confirmState.member.fullName}?`
                : "Revoke invitation?"
        }
        description={
          confirmState?.kind === "leave-self"
            ? "Your active participation will end now, while all historical membership periods and past expense splits remain intact."
            : confirmState?.kind === "remove-member"
              ? "This closes their active membership period from this moment forward. Historical expenses and membership records are preserved."
              : confirmState?.kind === "transfer-ownership"
                ? `${confirmState.member.fullName} will become the sole Trip Owner and Admin, and your role will change to Member. After transferring, you may leave or stay as a regular member.`
                : "Once revoked, this invitation link can no longer be used to join the trip."
        }
        confirmLabel={
          confirmState?.kind === "leave-self"
            ? "Leave Trip"
            : confirmState?.kind === "remove-member"
              ? "Remove Member"
              : confirmState?.kind === "transfer-ownership"
                ? "Transfer Ownership"
                : "Revoke Invite"
        }
        busy={confirmBusy}
        onConfirm={handleConfirmAction}
        onClose={() => setConfirmState(null)}
      />
    </div>
  );
}
