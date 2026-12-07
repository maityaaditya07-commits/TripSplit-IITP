"use server";

import { revalidatePath } from "next/cache";
import { publicEnv } from "@/lib/config/env";
import { mapDatabaseError } from "@/lib/errors/db-error";
import { createTripInviteFormSchema, revokeTripInviteSchema } from "@/lib/validations/members";
import type { ActionResult } from "@/services/auth.service";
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

export async function createTripInviteAction(input: {
  tripId: string;
  inviteEmail?: string;
  expiresInHours?: number;
}): Promise<ActionResult<{ inviteUrl: string; expiresAt: string }>> {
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
    const baseUrl = publicEnv.NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
    const inviteUrl = `${baseUrl}/invite/${rawToken}`;

    revalidatePath(`/trips/${parsed.data.tripId}/members`);
    revalidatePath(`/trips/${parsed.data.tripId}/overview`);

    return {
      ok: true,
      message: "Invitation link created. Copy and share it securely.",
      data: { inviteUrl, expiresAt },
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
