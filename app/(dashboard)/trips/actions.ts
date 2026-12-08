"use server";

import { revalidatePath } from "next/cache";
import { parseMajorAmountToMinor } from "@/engines/money";
import { getAuthenticatedUser, requireAuthenticatedUser } from "@/lib/auth/authorization";
import { getAppOrigin } from "@/lib/config/origin";
import { mapDatabaseError } from "@/lib/errors/db-error";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createTripInviteFormSchema, revokeTripInviteSchema } from "@/lib/validations/members";
import type { ActionResult } from "@/services/auth.service";
import { sendTripInviteEmail } from "@/services/email.service";
import { createExpenseService } from "@/services/expenses.service";
import {
  type CheapestTripPlansResult,
  findCheapestTripPlansService,
} from "@/services/gemini-plans.service";
import {
  acceptEmailInviteService,
  createTripInviteService,
  revokeTripInviteService,
} from "@/services/invitations.service";
import {
  leaveOrRemoveMemberService,
  rejoinTripMemberService,
  setMemberRoleService,
  transferTripOwnershipService,
} from "@/services/members.service";
import {
  createTripService,
  deleteTripService,
  transitionTripStatusService,
  updateTripDetailsService,
} from "@/services/trips.service";
import type { MemberRole, TripStatus } from "@/types";

export async function createTripAction(input: {
  name: string;
  description: string;
  originName: string;
  destinationName: string;
  startDate: string;
  endDate: string;
  baseCurrency: string;
}): Promise<ActionResult<{ tripId: string }>> {
  try {
    const { tripId } = await createTripService(input);
    revalidatePath("/dashboard");
    revalidatePath("/trips");
    return { ok: true, message: "Trip created successfully.", data: { tripId } };
  } catch (err) {
    const mapped = mapDatabaseError(err, "Unable to create trip.");
    return { ok: false, message: mapped.message };
  }
}

export async function updateTripAction(input: {
  tripId: string;
  name: string;
  description: string;
  originName: string;
  destinationName: string;
  startDate: string;
  endDate: string;
  baseCurrency: string;
}): Promise<ActionResult> {
  try {
    await updateTripDetailsService(input);
    revalidatePath("/dashboard");
    revalidatePath("/trips");
    revalidatePath(`/trips/${input.tripId}`, "layout");
    return { ok: true, message: "Trip details updated." };
  } catch (err) {
    const mapped = mapDatabaseError(err, "Unable to update trip details.");
    return { ok: false, message: mapped.message };
  }
}

export async function transitionTripStatusAction(input: {
  tripId: string;
  nextStatus: TripStatus;
}): Promise<ActionResult> {
  try {
    await transitionTripStatusService(input);
    revalidatePath("/dashboard");
    revalidatePath("/trips");
    revalidatePath(`/trips/${input.tripId}`, "layout");
    return { ok: true, message: `Trip marked as ${input.nextStatus}.` };
  } catch (err) {
    const mapped = mapDatabaseError(err, "Unable to change trip status.");
    return { ok: false, message: mapped.message };
  }
}

export async function deleteTripAction(tripId: string): Promise<ActionResult> {
  try {
    await deleteTripService(tripId);
    revalidatePath("/dashboard");
    revalidatePath("/trips");
    return { ok: true, message: "Trip deleted permanently." };
  } catch (err) {
    const mapped = mapDatabaseError(err, "Unable to delete trip.");
    return { ok: false, message: mapped.message };
  }
}

export async function findCheapestTripPlansAction(input: {
  tripName?: string;
  originName: string;
  destinationName: string;
  startDate: string;
  endDate: string;
  baseCurrency: string;
}): Promise<ActionResult<CheapestTripPlansResult>> {
  try {
    const data = await findCheapestTripPlansService(input);
    return {
      ok: true,
      message: "Cheapest online travel plans fetched.",
      data,
    };
  } catch (err) {
    const mapped = mapDatabaseError(err, "Unable to fetch cheapest travel plans.");
    return { ok: false, message: mapped.message };
  }
}

export async function recordPlannedBookingExpenseAction(input: {
  tripId: string;
  title: string;
  category: "transport" | "accommodation";
  amountText: string;
  currency: string;
  bookingUrl: string;
  description?: string;
}): Promise<ActionResult<{ expenseId: string }>> {
  try {
    const user = await requireAuthenticatedUser();
    const parsedAmount = parseMajorAmountToMinor(input.amountText, input.currency);
    if (!parsedAmount.ok || parsedAmount.amountMinor <= 0) {
      return {
        ok: false,
        message: parsedAmount.ok ? "Enter an amount greater than 0." : parsedAmount.error,
      };
    }

    const supabase = await createSupabaseServerClient();
    const { data: activeMembers, error: membersErr } = await supabase
      .from("trip_members")
      .select("user_id")
      .eq("trip_id", input.tripId)
      .eq("status", "active");

    if (membersErr) {
      throw mapDatabaseError(membersErr, "Unable to load trip members.");
    }

    const participantIds = (activeMembers ?? []).map((m) => m.user_id);
    if (!participantIds.includes(user.id)) {
      participantIds.push(user.id);
    }

    const result = await createExpenseService({
      tripId: input.tripId,
      title: input.title.slice(0, 160),
      description: input.description?.slice(0, 1000) ?? "",
      category: input.category,
      amountMinor: parsedAmount.amountMinor,
      currency: input.currency,
      paidBy: user.id,
      expenseDate: new Date().toISOString(),
      splitType: "equal",
      isFixedCost: false,
      notes: `Booked via TripSplit link: ${input.bookingUrl}`,
      participantIds,
    });

    revalidatePath(`/trips/${input.tripId}/expenses`);
    revalidatePath(`/trips/${input.tripId}/balances`);
    revalidatePath(`/trips/${input.tripId}/settlements`);
    revalidatePath(`/trips/${input.tripId}/analytics`);
    revalidatePath(`/trips/${input.tripId}/overview`);

    return {
      ok: true,
      message: "Added to Trip Expenses & Analytics.",
      data: result,
    };
  } catch (err) {
    const mapped = mapDatabaseError(err, "Unable to record booking expense.");
    return { ok: false, message: mapped.message };
  }
}

export async function createTripInviteAction(input: {
  tripId: string;
  inviteEmail?: string;
  expiresInHours?: number;
}): Promise<
  ActionResult<{
    inviteUrl: string;
    expiresAt: string;
    invitedEmail?: string;
    emailSent?: boolean;
    emailNote?: string;
  }>
> {
  const parsed = createTripInviteFormSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "Invalid invitation parameters.",
    };
  }

  try {
    const { rawToken, expiresAt } = await createTripInviteService({
      tripId: parsed.data.tripId,
      inviteEmail: parsed.data.inviteEmail ?? null,
      expiresInHours: parsed.data.expiresInHours,
    });
    const baseUrl = (await getAppOrigin()).replace(/\/$/, "");
    const inviteUrl = `${baseUrl}/invite/${rawToken}`;

    let emailSent = false;
    let emailNote: string | undefined;
    const invitedEmail = parsed.data.inviteEmail?.trim() || undefined;

    if (invitedEmail) {
      const [user, supabase] = await Promise.all([
        getAuthenticatedUser(),
        createSupabaseServerClient(),
      ]);
      const { data: tripRow } = await supabase
        .from("trips")
        .select("name")
        .eq("id", parsed.data.tripId)
        .maybeSingle();

      const inviterName =
        (typeof user?.user_metadata?.full_name === "string" && user.user_metadata.full_name) ||
        (typeof user?.user_metadata?.name === "string" && user.user_metadata.name) ||
        user?.email ||
        "A TripSplit member";
      const tripName = tripRow?.name || "a TripSplit trip";

      const emailResult = await sendTripInviteEmail({
        toEmail: invitedEmail,
        tripName,
        inviterName,
        inviteUrl,
        expiresAt,
      });

      emailSent = emailResult.sent;
      if (!emailResult.sent) {
        emailNote =
          emailResult.reason === "not_configured"
            ? `Click "Send Email" below to email ${invitedEmail}, or copy the invite link.`
            : emailResult.errorMessage ||
              "Automatic email failed; click Send Email or copy the link.";
      }
    }

    revalidatePath(`/trips/${parsed.data.tripId}/members`);
    revalidatePath(`/trips/${parsed.data.tripId}/overview`);

    return {
      ok: true,
      message: invitedEmail
        ? emailSent
          ? `Invitation email sent to ${invitedEmail}. They will not be added until they accept.`
          : "Pending invitation link created. Share it with your friend—they won't be added until they accept."
        : "Invitation link created. Copy and share it securely.",
      data: { inviteUrl, expiresAt, invitedEmail, emailSent, emailNote },
    };
  } catch (err) {
    const mapped = mapDatabaseError(err, "Unable to create invitation.");
    return { ok: false, message: mapped.message };
  }
}

export async function revokeTripInviteAction(input: {
  tripId: string;
  inviteId: string;
}): Promise<ActionResult> {
  const parsed = revokeTripInviteSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, message: "Invalid invitation identifier." };
  }

  try {
    await revokeTripInviteService(parsed.data.tripId, parsed.data.inviteId);
    revalidatePath(`/trips/${parsed.data.tripId}/members`);
    revalidatePath(`/trips/${parsed.data.tripId}/overview`);
    return { ok: true, message: "Invitation revoked." };
  } catch (err) {
    const mapped = mapDatabaseError(err, "Unable to revoke invitation.");
    return { ok: false, message: mapped.message };
  }
}

export async function acceptEmailInviteAction(
  inviteId: string
): Promise<ActionResult<{ tripId: string }>> {
  try {
    const { tripId } = await acceptEmailInviteService(inviteId);
    revalidatePath("/dashboard");
    revalidatePath("/trips");
    revalidatePath(`/trips/${tripId}`, "layout");
    return { ok: true, message: "Joined trip successfully.", data: { tripId } };
  } catch (err) {
    const mapped = mapDatabaseError(err, "Unable to accept invitation.");
    return { ok: false, message: mapped.message };
  }
}

export async function setMemberRoleAction(input: {
  tripId: string;
  targetUserId: string;
  role: MemberRole;
}): Promise<ActionResult> {
  try {
    await setMemberRoleService(input);
    revalidatePath(`/trips/${input.tripId}/members`);
    revalidatePath(`/trips/${input.tripId}/overview`);
    return { ok: true, message: `Member role updated to ${input.role}.` };
  } catch (err) {
    const mapped = mapDatabaseError(err, "Unable to update member role.");
    return { ok: false, message: mapped.message };
  }
}

export async function leaveOrRemoveMemberAction(input: {
  tripId: string;
  targetUserId?: string;
  reason?: string;
}): Promise<ActionResult> {
  try {
    await leaveOrRemoveMemberService(input);
    revalidatePath("/dashboard");
    revalidatePath("/trips");
    revalidatePath(`/trips/${input.tripId}`, "layout");
    return {
      ok: true,
      message: input.targetUserId
        ? "Member departed from active participation; history preserved."
        : "You have left this trip.",
    };
  } catch (err) {
    const mapped = mapDatabaseError(err, "Unable to process departure.");
    return { ok: false, message: mapped.message };
  }
}

export async function rejoinTripMemberAction(input: {
  tripId: string;
  targetUserId: string;
}): Promise<ActionResult> {
  try {
    await rejoinTripMemberService(input);
    revalidatePath(`/trips/${input.tripId}/members`);
    revalidatePath(`/trips/${input.tripId}/overview`);
    return {
      ok: true,
      message: "Member reactivated with a new membership period.",
    };
  } catch (err) {
    const mapped = mapDatabaseError(err, "Unable to reactivate member.");
    return { ok: false, message: mapped.message };
  }
}

export async function transferTripOwnershipAction(input: {
  tripId: string;
  newOwnerId: string;
}): Promise<ActionResult> {
  try {
    await transferTripOwnershipService(input);
    revalidatePath("/dashboard");
    revalidatePath("/trips");
    revalidatePath(`/trips/${input.tripId}`, "layout");
    return {
      ok: true,
      message: "Trip ownership transferred. You are now a regular trip member.",
    };
  } catch (err) {
    const mapped = mapDatabaseError(err, "Unable to transfer trip ownership.");
    return { ok: false, message: mapped.message };
  }
}
