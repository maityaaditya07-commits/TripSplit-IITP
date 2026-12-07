import type { TransportMode } from "@/types";

export interface OrderedStopNode {
  id: string;
  sequenceOrder: number;
}

export interface LegConnection {
  id?: string;
  fromStopId: string;
  toStopId: string;
  transportMode: TransportMode;
  notes?: string;
}

/**
 * Derives expected consecutive (fromStopId, toStopId) pairs for an ordered stop list.
 */
export function deriveExpectedLegPairs(
  orderedStopIds: ReadonlyArray<string>
): Array<{ fromStopId: string; toStopId: string }> {
  const pairs: Array<{ fromStopId: string; toStopId: string }> = [];
  for (let i = 0; i < orderedStopIds.length - 1; i++) {
    const fromStopId = orderedStopIds[i];
    const toStopId = orderedStopIds[i + 1];
    if (fromStopId && toStopId && fromStopId !== toStopId) {
      pairs.push({ fromStopId, toStopId });
    }
  }
  return pairs;
}

/**
 * Reconciles legs after reordering or inserting/removing stops:
 * - Preserves existing leg metadata ONLY when the exact consecutive pair remains adjacent.
 * - Drops stale legs that are no longer consecutive.
 * - Initializes newly adjacent pairs with a clean default transport mode.
 */
export function reconcileLegsForOrder(
  orderedStopIds: ReadonlyArray<string>,
  existingLegs: ReadonlyArray<LegConnection>,
  defaultMode: TransportMode = "car"
): LegConnection[] {
  const existingByPair = new Map<string, LegConnection>();
  for (const leg of existingLegs) {
    existingByPair.set(`${leg.fromStopId}->${leg.toStopId}`, leg);
  }

  return deriveExpectedLegPairs(orderedStopIds).map(({ fromStopId, toStopId }) => {
    const existing = existingByPair.get(`${fromStopId}->${toStopId}`);
    if (existing) {
      return existing;
    }
    return {
      fromStopId,
      toStopId,
      transportMode: defaultMode,
      notes: "",
    };
  });
}

/**
 * Moves a stop identifier from `fromIndex` to `toIndex` without mutating the input array.
 */
export function moveStopInOrder(
  orderedIds: ReadonlyArray<string>,
  fromIndex: number,
  toIndex: number
): string[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= orderedIds.length ||
    toIndex >= orderedIds.length ||
    fromIndex === toIndex
  ) {
    return [...orderedIds];
  }

  const next = [...orderedIds];
  const [moved] = next.splice(fromIndex, 1);
  if (moved !== undefined) {
    next.splice(toIndex, 0, moved);
  }
  return next;
}

/**
 * Validates that optional stop arrival/departure timestamps sit sensibly within the trip date range
 * (allowing a +/- 1 day transit buffer around trip start/end dates for overnight travel).
 */
export function validateStopDatesWithinTrip(params: {
  arrivalAt: string | null;
  departureAt: string | null;
  tripStartDate: string;
  tripEndDate: string;
}): { valid: boolean; reason?: string } {
  const { arrivalAt, departureAt, tripStartDate, tripEndDate } = params;
  const minMs = Date.parse(`${tripStartDate}T00:00:00Z`) - 24 * 60 * 60 * 1000;
  const maxMs = Date.parse(`${tripEndDate}T23:59:59Z`) + 24 * 60 * 60 * 1000;

  if (arrivalAt !== null) {
    const arrMs = Date.parse(arrivalAt);
    if (Number.isNaN(arrMs)) {
      return { valid: false, reason: "Arrival date/time is invalid." };
    }
    if (arrMs < minMs || arrMs > maxMs) {
      return {
        valid: false,
        reason: `Stop arrival must fall within the trip window (${tripStartDate} to ${tripEndDate}).`,
      };
    }
  }

  if (departureAt !== null) {
    const depMs = Date.parse(departureAt);
    if (Number.isNaN(depMs)) {
      return { valid: false, reason: "Departure date/time is invalid." };
    }
    if (depMs < minMs || depMs > maxMs) {
      return {
        valid: false,
        reason: `Stop departure must fall within the trip window (${tripStartDate} to ${tripEndDate}).`,
      };
    }
  }

  if (
    arrivalAt !== null &&
    departureAt !== null &&
    Date.parse(departureAt) < Date.parse(arrivalAt)
  ) {
    return { valid: false, reason: "Arrival time must not occur after departure time." };
  }

  return { valid: true };
}
