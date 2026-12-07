"use server";

import { revalidatePath } from "next/cache";
import { mapDatabaseError } from "@/lib/errors/db-error";
import type { ActionResult } from "@/services/auth.service";
import { acceptTripInviteService } from "@/services/invitations.service";

export async function acceptTokenInviteAction(
  rawToken: string
): Promise<ActionResult<{ tripId: string }>> {
  try {
    const { tripId } = await acceptTripInviteService(rawToken);
    revalidatePath("/dashboard");
    revalidatePath("/trips");
    revalidatePath(`/trips/${tripId}`, "layout");
    return { ok: true, message: "Welcome aboard! You have joined the trip.", data: { tripId } };
  } catch (err) {
    const mapped = mapDatabaseError(err, "Unable to accept this invitation.");
    return { ok: false, message: mapped.message };
  }
}
