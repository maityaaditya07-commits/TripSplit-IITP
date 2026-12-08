import { describe, expect, it } from "vitest";
import { resolveExpenseIsoTimestamp } from "@/components/expenses/expense-form-dialog";
import {
  getEligibleMemberIdsAt,
  isUserEligibleInPeriods,
  validateMembershipPeriods,
  type MembershipPeriodRecord,
} from "@/engines/membership-eligibility";

const TRIP_A = "11111111-1111-4111-8111-111111111111";
const TRIP_B = "22222222-2222-4222-8222-222222222222";

const PERIODS: MembershipPeriodRecord[] = [
  // Aman: Day 1 -> active
  {
    tripId: TRIP_A,
    userId: "aman",
    joinedAt: "2026-12-01T00:00:00Z",
    leftAt: null,
  },
  // Neha: late joiner on Day 4 at 09:00 UTC
  {
    tripId: TRIP_A,
    userId: "neha",
    joinedAt: "2026-12-04T09:00:00Z",
    leftAt: null,
  },
  // Karan: left Day 3 at 18:00 UTC, rejoined Day 6 at 08:00 UTC
  {
    tripId: TRIP_A,
    userId: "karan",
    joinedAt: "2026-12-01T00:00:00Z",
    leftAt: "2026-12-03T18:00:00Z",
  },
  {
    tripId: TRIP_A,
    userId: "karan",
    joinedAt: "2026-12-06T08:00:00Z",
    leftAt: null,
  },
];

describe("Membership period eligibility rules", () => {
  it("excludes expense before joining and includes expense exactly at joining boundary", () => {
    expect(isUserEligibleInPeriods(PERIODS, TRIP_A, "neha", "2026-12-04T08:59:59Z")).toBe(false);
    expect(isUserEligibleInPeriods(PERIODS, TRIP_A, "neha", "2026-12-04T09:00:00Z")).toBe(true);
    expect(getEligibleMemberIdsAt(PERIODS, TRIP_A, "2026-12-02T20:00:00Z")).toEqual([
      "aman",
      "karan",
    ]);
  });

  it("includes expense at exact leaving boundary and excludes expense strictly after leaving", () => {
    expect(isUserEligibleInPeriods(PERIODS, TRIP_A, "karan", "2026-12-03T18:00:00Z")).toBe(true);
    expect(isUserEligibleInPeriods(PERIODS, TRIP_A, "karan", "2026-12-03T18:00:01Z")).toBe(false);
  });

  it("handles leave-and-rejoin multiple membership periods without overwriting history", () => {
    // Day 5 gap -> Karan excluded
    expect(isUserEligibleInPeriods(PERIODS, TRIP_A, "karan", "2026-12-05T12:00:00Z")).toBe(false);
    expect(getEligibleMemberIdsAt(PERIODS, TRIP_A, "2026-12-05T12:00:00Z")).toEqual([
      "aman",
      "neha",
    ]);

    // Day 6 after rejoin -> Karan included again
    expect(isUserEligibleInPeriods(PERIODS, TRIP_A, "karan", "2026-12-06T10:00:00Z")).toBe(true);
    expect(getEligibleMemberIdsAt(PERIODS, TRIP_A, "2026-12-06T10:00:00Z")).toEqual([
      "aman",
      "neha",
      "karan",
    ]);
  });

  it("validates invalid or overlapping membership periods and missing records", () => {
    expect(validateMembershipPeriods(PERIODS).valid).toBe(true);
    expect(isUserEligibleInPeriods([], TRIP_A, "neha", "2026-12-04T10:00:00Z")).toBe(false);

    // Inverted dates
    expect(
      validateMembershipPeriods([
        {
          tripId: TRIP_A,
          userId: "bad",
          joinedAt: "2026-12-05T00:00:00Z",
          leftAt: "2026-12-03T00:00:00Z",
        },
      ]).valid
    ).toBe(false);

    // Overlapping periods
    expect(
      validateMembershipPeriods([
        {
          tripId: TRIP_A,
          userId: "overlap",
          joinedAt: "2026-12-01T00:00:00Z",
          leftAt: "2026-12-05T00:00:00Z",
        },
        {
          tripId: TRIP_A,
          userId: "overlap",
          joinedAt: "2026-12-04T00:00:00Z",
          leftAt: null,
        },
      ]).valid
    ).toBe(false);
  });

  it("normalizes different timezone offsets to UTC and rejects ambiguous timestamps", () => {
    // 2026-12-04T14:30:00+05:30 === 2026-12-04T09:00:00Z (Neha's exact join instant)
    expect(isUserEligibleInPeriods(PERIODS, TRIP_A, "neha", "2026-12-04T14:30:00+05:30")).toBe(
      true
    );
    expect(isUserEligibleInPeriods(PERIODS, TRIP_A, "neha", "2026-12-04T14:29:59+05:30")).toBe(
      false
    );

    expect(() => isUserEligibleInPeriods(PERIODS, TRIP_A, "neha", "2026-12-04T09:00:00")).toThrow(
      /explicit UTC\/offset/i
    );
  });

  it("prevents cross-trip eligibility leakage", () => {
    expect(isUserEligibleInPeriods(PERIODS, TRIP_B, "aman", "2026-12-02T20:00:00Z")).toBe(false);
    expect(getEligibleMemberIdsAt(PERIODS, TRIP_B, "2026-12-02T20:00:00Z")).toEqual([]);
  });

  it("preserves sub-second ISO precision on unchanged expense dates for fractional-second joined_at", () => {
    const joinedAt = "2026-12-08T06:48:21.742Z";
    const createdAt = "2026-12-08T06:48:21.900Z";
    const truncatedLocal = "2026-12-08T12:18:21";
    const period: MembershipPeriodRecord[] = [
      { tripId: TRIP_A, userId: "neha", joinedAt, leftAt: null },
    ];

    // Unchanged new or edited expense keeps exact millisecond timestamp (.900Z >= .742Z)
    const unchangedIso = resolveExpenseIsoTimestamp(createdAt, truncatedLocal, false);
    expect(unchangedIso).toBe(createdAt);
    expect(isUserEligibleInPeriods(period, TRIP_A, "neha", unchangedIso!)).toBe(true);

    // Explicitly edited date converts from local datetime string
    const editedIso = resolveExpenseIsoTimestamp(createdAt, "2026-12-09T10:30:00", true);
    expect(editedIso).toBe(new Date("2026-12-09T10:30:00").toISOString());
    expect(resolveExpenseIsoTimestamp(createdAt, "", true)).toBeNull();
  });
});
