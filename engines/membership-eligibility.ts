export interface MembershipPeriodRecord {
  tripId: string;
  userId: string;
  joinedAt: string | Date;
  leftAt: string | Date | null;
}

export interface PeriodValidationResult {
  valid: boolean;
  error?: string;
}

function toEpochMs(value: string | Date): number {
  if (typeof value === "string") {
    const trimmed = value.trim();
    // Require explicit timezone offset or Z on ISO strings to avoid host-timezone ambiguity
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(trimmed) && !/(Z|[+-]\d{2}:?\d{2})$/i.test(trimmed)) {
      throw new Error(`Timestamp must include an explicit UTC/offset timezone: ${value}`);
    }
  }
  const ms = value instanceof Date ? value.getTime() : Date.parse(value);
  if (!Number.isFinite(ms)) {
    throw new Error(`Invalid timestamp encountered in membership period: ${String(value)}`);
  }
  return ms;
}

/**
 * Validates that a set of membership periods contains no inverted bounds (`leftAt < joinedAt`)
 * and no overlapping `[joinedAt, leftAt)` windows for the same `(tripId, userId)`.
 */
export function validateMembershipPeriods(
  periods: ReadonlyArray<MembershipPeriodRecord>
): PeriodValidationResult {
  const byMember = new Map<string, Array<{ startMs: number; endMs: number | null }>>();

  for (const period of periods) {
    let startMs: number;
    let endMs: number | null;
    try {
      startMs = toEpochMs(period.joinedAt);
      endMs = period.leftAt !== null ? toEpochMs(period.leftAt) : null;
    } catch (err) {
      return {
        valid: false,
        error: err instanceof Error ? err.message : "Invalid membership period timestamp.",
      };
    }

    if (endMs !== null && endMs < startMs) {
      return {
        valid: false,
        error: "Membership departure timestamp cannot precede joining timestamp.",
      };
    }

    const key = `${period.tripId}:${period.userId}`;
    const existing = byMember.get(key) ?? [];
    existing.push({ startMs, endMs });
    byMember.set(key, existing);
  }

  for (const intervals of byMember.values()) {
    const sorted = [...intervals].sort((a, b) => a.startMs - b.startMs);
    for (let i = 0; i < sorted.length - 1; i++) {
      const current = sorted[i];
      const next = sorted[i + 1];
      if (!current || !next) continue;
      if (current.endMs === null || current.endMs > next.startMs) {
        return {
          valid: false,
          error: "Overlapping membership periods are not permitted for the same member.",
        };
      }
    }
  }

  return { valid: true };
}

/**
 * Deterministic membership eligibility policy matching PostgreSQL `is_user_eligible_at`.
 *
 * Policy:
 * - All timestamps are normalized to UTC epoch milliseconds.
 * - Boundaries are INCLUSIVE on both ends: `[joinedAt, leftAt]` when departed, or `[joinedAt, +∞)` when active.
 * - Supports multiple historical periods (leave & rejoin) without modifying prior periods.
 * - Users with missing membership periods are strictly ineligible.
 */
export function isUserEligibleInPeriods(
  periods: ReadonlyArray<MembershipPeriodRecord>,
  tripId: string,
  userId: string,
  expenseAt: string | Date
): boolean {
  const targetMs = toEpochMs(expenseAt);

  return periods.some((period) => {
    if (period.tripId !== tripId || period.userId !== userId) {
      return false;
    }
    const joinedMs = toEpochMs(period.joinedAt);
    const leftMs = period.leftAt !== null ? toEpochMs(period.leftAt) : null;

    if (targetMs < joinedMs) {
      return false;
    }
    if (leftMs !== null && targetMs > leftMs) {
      return false;
    }
    return true;
  });
}

/**
 * Returns the deduplicated list of userIds eligible for an expense at `expenseAt`.
 */
export function getEligibleMemberIdsAt(
  periods: ReadonlyArray<MembershipPeriodRecord>,
  tripId: string,
  expenseAt: string | Date
): string[] {
  const targetMs = toEpochMs(expenseAt);
  const eligible = new Set<string>();
  for (const period of periods) {
    if (period.tripId !== tripId || eligible.has(period.userId)) continue;
    const joinedMs = toEpochMs(period.joinedAt);
    if (targetMs < joinedMs) continue;
    if (period.leftAt !== null) {
      const leftMs = toEpochMs(period.leftAt);
      if (targetMs > leftMs) continue;
    }
    eligible.add(period.userId);
  }
  return Array.from(eligible);
}
