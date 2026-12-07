import { validateStopDatesWithinTrip } from "@/engines/itinerary.engine";
import { requireTripMembership } from "@/lib/auth/authorization";
import { AppError, mapDatabaseError } from "@/lib/errors/db-error";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  deleteStopSchema,
  insertStopSchema,
  reorderStopsSchema,
  updateLegSchema,
  updateStopSchema,
  type InsertStopInput,
  type UpdateLegInput,
  type UpdateStopInput,
} from "@/lib/validations/itinerary";
import type { TransportMode, TripStatus } from "@/types";

export interface ItineraryStopItem {
  id: string;
  tripId: string;
  name: string;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  sequenceOrder: number;
  arrivalAt: string | null;
  departureAt: string | null;
  stayDurationMinutes: number | null;
  notes: string;
}

export interface ItineraryLegItem {
  id: string;
  tripId: string;
  fromStopId: string;
  toStopId: string;
  transportMode: TransportMode;
  distanceMeters: number | null;
  estimatedDurationMinutes: number | null;
  departureAt: string | null;
  arrivalAt: string | null;
  notes: string;
}

export interface TripItineraryData {
  tripId: string;
  tripName: string;
  originName: string;
  destinationName: string;
  startDate: string;
  endDate: string;
  status: TripStatus;
  itineraryVersion: number;
  canEdit: boolean;
  stops: ItineraryStopItem[];
  legs: ItineraryLegItem[];
}

export async function getTripItineraryService(tripId: string): Promise<TripItineraryData> {
  const auth = await requireTripMembership(tripId);
  const supabase = await createSupabaseServerClient();

  const [
    { data: trip, error: tripErr },
    { data: stopRows, error: stopsErr },
    { data: legRows, error: legsErr },
  ] = await Promise.all([
    supabase
      .from("trips")
      .select(
        "id, name, origin_name, destination_name, start_date, end_date, status, itinerary_version"
      )
      .eq("id", tripId)
      .maybeSingle(),
    supabase
      .from("trip_stops")
      .select(
        "id, trip_id, name, address, latitude, longitude, sequence_order, arrival_at, departure_at, stay_duration_minutes, notes"
      )
      .eq("trip_id", tripId)
      .order("sequence_order", { ascending: true }),
    supabase
      .from("trip_legs")
      .select(
        "id, trip_id, from_stop_id, to_stop_id, transport_mode, distance_meters, estimated_duration_minutes, departure_at, arrival_at, notes"
      )
      .eq("trip_id", tripId),
  ]);

  if (tripErr) throw mapDatabaseError(tripErr, "Unable to load trip itinerary.");
  if (!trip) throw new AppError("NOT_FOUND", "Trip not found.", 404);
  if (stopsErr) throw mapDatabaseError(stopsErr, "Unable to load itinerary stops.");
  if (legsErr) throw mapDatabaseError(legsErr, "Unable to load itinerary transport legs.");

  return {
    tripId: trip.id,
    tripName: trip.name,
    originName: trip.origin_name,
    destinationName: trip.destination_name,
    startDate: trip.start_date,
    endDate: trip.end_date,
    status: trip.status,
    itineraryVersion: trip.itinerary_version,
    canEdit: auth.status === "active" && trip.status !== "archived",
    stops: (stopRows ?? []).map((s) => ({
      id: s.id,
      tripId: s.trip_id,
      name: s.name,
      address: s.address,
      latitude: s.latitude,
      longitude: s.longitude,
      sequenceOrder: s.sequence_order,
      arrivalAt: s.arrival_at,
      departureAt: s.departure_at,
      stayDurationMinutes: s.stay_duration_minutes,
      notes: s.notes,
    })),
    legs: (legRows ?? []).map((l) => ({
      id: l.id,
      tripId: l.trip_id,
      fromStopId: l.from_stop_id,
      toStopId: l.to_stop_id,
      transportMode: l.transport_mode,
      distanceMeters: l.distance_meters,
      estimatedDurationMinutes: l.estimated_duration_minutes,
      departureAt: l.departure_at,
      arrivalAt: l.arrival_at,
      notes: l.notes,
    })),
  };
}

async function fetchTripDateWindow(tripId: string): Promise<{
  startDate: string;
  endDate: string;
  status: TripStatus;
}> {
  const supabase = await createSupabaseServerClient();
  const { data: trip, error } = await supabase
    .from("trips")
    .select("start_date, end_date, status")
    .eq("id", tripId)
    .maybeSingle();

  if (error) throw mapDatabaseError(error, "Unable to verify trip dates.");
  if (!trip) throw new AppError("NOT_FOUND", "Trip not found.", 404);
  if (trip.status === "archived") {
    throw new AppError("FORBIDDEN", "Archived trips are read-only.", 403);
  }
  return {
    startDate: trip.start_date,
    endDate: trip.end_date,
    status: trip.status,
  };
}

export async function insertTripStopService(
  input: InsertStopInput | Record<string, unknown>
): Promise<{ stopId: string; newVersion: number }> {
  const parsed = insertStopSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid stop details.",
      400
    );
  }

  await requireTripMembership(parsed.data.tripId, { requireActive: true });
  const tripWindow = await fetchTripDateWindow(parsed.data.tripId);

  const dateCheck = validateStopDatesWithinTrip({
    arrivalAt: parsed.data.arrivalAt,
    departureAt: parsed.data.departureAt,
    tripStartDate: tripWindow.startDate,
    tripEndDate: tripWindow.endDate,
  });
  if (!dateCheck.valid) {
    throw new AppError("VALIDATION_ERROR", dateCheck.reason ?? "Invalid stop dates.", 400);
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("insert_trip_stop", {
    p_trip_id: parsed.data.tripId,
    p_name: parsed.data.name,
    p_address: parsed.data.address,
    p_latitude: parsed.data.latitude,
    p_longitude: parsed.data.longitude,
    p_arrival_at: parsed.data.arrivalAt,
    p_departure_at: parsed.data.departureAt,
    p_stay_duration_minutes: parsed.data.stayDurationMinutes,
    p_notes: parsed.data.notes,
    p_insert_after_stop_id: parsed.data.insertAfterStopId,
    p_insert_at_start: parsed.data.insertAtStart,
    p_expected_version: parsed.data.expectedVersion,
  });

  if (error || !data?.[0]) {
    throw mapDatabaseError(error, "Unable to add itinerary stop.");
  }

  return {
    stopId: data[0].stop_id,
    newVersion: data[0].new_itinerary_version,
  };
}

export async function updateTripStopService(
  input: UpdateStopInput | Record<string, unknown>
): Promise<{ newVersion: number }> {
  const parsed = updateStopSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid stop details.",
      400
    );
  }

  await requireTripMembership(parsed.data.tripId, { requireActive: true });
  const tripWindow = await fetchTripDateWindow(parsed.data.tripId);

  const dateCheck = validateStopDatesWithinTrip({
    arrivalAt: parsed.data.arrivalAt,
    departureAt: parsed.data.departureAt,
    tripStartDate: tripWindow.startDate,
    tripEndDate: tripWindow.endDate,
  });
  if (!dateCheck.valid) {
    throw new AppError("VALIDATION_ERROR", dateCheck.reason ?? "Invalid stop dates.", 400);
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("update_trip_stop", {
    p_trip_id: parsed.data.tripId,
    p_stop_id: parsed.data.stopId,
    p_name: parsed.data.name,
    p_address: parsed.data.address,
    p_latitude: parsed.data.latitude,
    p_longitude: parsed.data.longitude,
    p_arrival_at: parsed.data.arrivalAt,
    p_departure_at: parsed.data.departureAt,
    p_stay_duration_minutes: parsed.data.stayDurationMinutes,
    p_notes: parsed.data.notes,
  });

  if (error || typeof data !== "number") {
    throw mapDatabaseError(error, "Unable to update itinerary stop.");
  }

  return { newVersion: data };
}

export async function deleteTripStopService(input: {
  tripId: string;
  stopId: string;
  expectedVersion?: number | null;
}): Promise<{ newVersion: number }> {
  const parsed = deleteStopSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Invalid stop delete request.", 400);
  }

  await requireTripMembership(parsed.data.tripId, { requireActive: true });
  await fetchTripDateWindow(parsed.data.tripId);

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("delete_trip_stop_and_reconcile", {
    p_trip_id: parsed.data.tripId,
    p_stop_id: parsed.data.stopId,
    p_expected_version: parsed.data.expectedVersion,
  });

  if (error || typeof data !== "number") {
    throw mapDatabaseError(error, "Unable to delete stop.");
  }

  return { newVersion: data };
}

export async function reorderTripStopsService(input: {
  tripId: string;
  orderedStopIds: string[];
  expectedVersion: number;
}): Promise<{ newVersion: number }> {
  const parsed = reorderStopsSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid stop order.",
      400
    );
  }

  await requireTripMembership(parsed.data.tripId, { requireActive: true });
  await fetchTripDateWindow(parsed.data.tripId);

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("reorder_trip_stops_atomic", {
    p_trip_id: parsed.data.tripId,
    p_ordered_stop_ids: parsed.data.orderedStopIds,
    p_expected_version: parsed.data.expectedVersion,
  });

  if (error || typeof data !== "number") {
    throw mapDatabaseError(error, "Unable to reorder stops.");
  }

  return { newVersion: data };
}

export async function updateTripLegService(
  input: UpdateLegInput | Record<string, unknown>
): Promise<void> {
  const parsed = updateLegSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid transport leg details.",
      400
    );
  }

  await requireTripMembership(parsed.data.tripId, { requireActive: true });
  await fetchTripDateWindow(parsed.data.tripId);

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("update_trip_leg", {
    p_trip_id: parsed.data.tripId,
    p_leg_id: parsed.data.legId,
    p_transport_mode: parsed.data.transportMode,
    p_departure_at: parsed.data.departureAt,
    p_arrival_at: parsed.data.arrivalAt,
    p_notes: parsed.data.notes,
  });

  if (error) {
    throw mapDatabaseError(error, "Unable to update transport leg.");
  }
}
