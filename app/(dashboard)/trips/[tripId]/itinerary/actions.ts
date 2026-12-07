"use server";

import { revalidatePath } from "next/cache";
import { requireTripMembership } from "@/lib/auth/authorization";
import { mapDatabaseError } from "@/lib/errors/db-error";
import type { ActionResult } from "@/services/auth.service";
import { defaultGeocodingProvider, type GeocodingCandidate } from "@/services/geocoding.provider";
import {
  deleteTripStopService,
  insertTripStopService,
  reorderTripStopsService,
  updateTripLegService,
  updateTripStopService,
} from "@/services/itinerary.service";
import type { TransportMode } from "@/types";

export async function insertStopAction(input: {
  tripId: string;
  name: string;
  address?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  arrivalAt?: string | null;
  departureAt?: string | null;
  stayDurationMinutes?: number | null;
  notes?: string;
  insertAfterStopId?: string | null;
  insertAtStart?: boolean;
  expectedVersion?: number | null;
}): Promise<ActionResult<{ stopId: string; newVersion: number }>> {
  try {
    const result = await insertTripStopService(input);
    revalidatePath(`/trips/${input.tripId}/itinerary`);
    revalidatePath(`/trips/${input.tripId}/overview`);
    return { ok: true, message: "Stop added to itinerary.", data: result };
  } catch (err) {
    const mapped = mapDatabaseError(err, "Unable to add stop.");
    return { ok: false, message: mapped.message };
  }
}

export async function updateStopAction(input: {
  tripId: string;
  stopId: string;
  name: string;
  address?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  arrivalAt?: string | null;
  departureAt?: string | null;
  stayDurationMinutes?: number | null;
  notes?: string;
}): Promise<ActionResult<{ newVersion: number }>> {
  try {
    const result = await updateTripStopService(input);
    revalidatePath(`/trips/${input.tripId}/itinerary`);
    revalidatePath(`/trips/${input.tripId}/overview`);
    return { ok: true, message: "Stop details updated.", data: result };
  } catch (err) {
    const mapped = mapDatabaseError(err, "Unable to update stop.");
    return { ok: false, message: mapped.message };
  }
}

export async function deleteStopAction(input: {
  tripId: string;
  stopId: string;
  expectedVersion?: number | null;
}): Promise<ActionResult<{ newVersion: number }>> {
  try {
    const result = await deleteTripStopService(input);
    revalidatePath(`/trips/${input.tripId}/itinerary`);
    revalidatePath(`/trips/${input.tripId}/overview`);
    return { ok: true, message: "Stop removed and route legs reconciled.", data: result };
  } catch (err) {
    const mapped = mapDatabaseError(err, "Unable to delete stop.");
    return { ok: false, message: mapped.message };
  }
}

export async function reorderStopsAction(input: {
  tripId: string;
  orderedStopIds: string[];
  expectedVersion: number;
}): Promise<ActionResult<{ newVersion: number; conflict?: boolean }>> {
  try {
    const result = await reorderTripStopsService(input);
    revalidatePath(`/trips/${input.tripId}/itinerary`);
    revalidatePath(`/trips/${input.tripId}/overview`);
    return { ok: true, message: "Itinerary order updated.", data: result };
  } catch (err) {
    const mapped = mapDatabaseError(err, "Unable to reorder stops.");
    if (mapped.code === "CONFLICT") {
      revalidatePath(`/trips/${input.tripId}/itinerary`);
      return {
        ok: false,
        message: mapped.message,
        data: { newVersion: input.expectedVersion, conflict: true },
      };
    }
    return { ok: false, message: mapped.message };
  }
}

export async function updateLegAction(input: {
  tripId: string;
  legId: string;
  transportMode: TransportMode;
  departureAt?: string | null;
  arrivalAt?: string | null;
  notes?: string;
}): Promise<ActionResult> {
  try {
    await updateTripLegService(input);
    revalidatePath(`/trips/${input.tripId}/itinerary`);
    return { ok: true, message: "Transport leg updated." };
  } catch (err) {
    const mapped = mapDatabaseError(err, "Unable to update transport leg.");
    return { ok: false, message: mapped.message };
  }
}

export async function searchPlacesAction(
  tripId: string,
  query: string
): Promise<ActionResult<{ candidates: GeocodingCandidate[] }>> {
  try {
    await requireTripMembership(tripId, { requireActive: true });
    const res = await defaultGeocodingProvider.searchPlace(query);
    if (!res.ok) {
      return {
        ok: false,
        message: res.error ?? "Place lookup unavailable. Enter coordinates manually.",
      };
    }
    return {
      ok: true,
      message: res.candidates.length > 0 ? "Select a matching location." : "No places found.",
      data: { candidates: res.candidates },
    };
  } catch (err) {
    const mapped = mapDatabaseError(err, "Place search failed.");
    return { ok: false, message: mapped.message };
  }
}
