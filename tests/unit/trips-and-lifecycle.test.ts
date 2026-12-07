import { describe, expect, it } from "vitest";
import {
  createTripInviteFormSchema,
  leaveOrRemoveMemberSchema,
  setMemberRoleSchema,
} from "@/lib/validations/members";
import {
  createTripSchema,
  isTripCurrencyChangeSafe,
  isValidTripTransition,
  sanitizePlainText,
} from "@/lib/validations/trips";
import { formatActivitySummary } from "@/services/activity.service";

const TRIP_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "22222222-2222-4222-8222-222222222222";

describe("Trip validation & lifecycle rules", () => {
  it("validates and sanitizes valid trip creation inputs", () => {
    const parsed = createTripSchema.parse({
      name: "  Rajasthan\u0000 Winter Circuit  ",
      description: "  Six-day group trip ",
      originName: " New Delhi ",
      destinationName: " Udaipur ",
      startDate: "2026-12-10",
      endDate: "2026-12-16",
      baseCurrency: "INR",
    });

    expect(parsed.name).toBe("Rajasthan Winter Circuit");
    expect(parsed.originName).toBe("New Delhi");
    expect(parsed.baseCurrency).toBe("INR");
    expect(sanitizePlainText("hello\u0007world")).toBe("helloworld");
  });

  it("rejects empty names, impossible calendar dates, and endDate < startDate", () => {
    expect(
      createTripSchema.safeParse({
        name: "   ",
        originName: "Delhi",
        destinationName: "Jaipur",
        startDate: "2026-12-10",
        endDate: "2026-12-12",
      }).success
    ).toBe(false);

    expect(
      createTripSchema.safeParse({
        name: "Invalid Calendar",
        originName: "Delhi",
        destinationName: "Jaipur",
        startDate: "2026-02-30",
        endDate: "2026-03-02",
      }).success
    ).toBe(false);

    const reversedDates = createTripSchema.safeParse({
      name: "Reversed Dates",
      originName: "Delhi",
      destinationName: "Jaipur",
      startDate: "2026-12-16",
      endDate: "2026-12-10",
    });
    expect(reversedDates.success).toBe(false);
  });

  it("enforces valid trip lifecycle transitions only", () => {
    expect(isValidTripTransition("upcoming", "active")).toBe(true);
    expect(isValidTripTransition("upcoming", "completed")).toBe(true);
    expect(isValidTripTransition("active", "completed")).toBe(true);
    expect(isValidTripTransition("completed", "archived")).toBe(true);

    expect(isValidTripTransition("active", "active")).toBe(false);
    expect(isValidTripTransition("completed", "upcoming")).toBe(false);
    expect(isValidTripTransition("archived", "active")).toBe(false);
    expect(isValidTripTransition("archived", "completed")).toBe(false);
  });

  it("locks currency changes once expenses or active settlements exist", () => {
    expect(
      isTripCurrencyChangeSafe({ activeExpenseCount: 0, nonCancelledSettlementCount: 0 })
    ).toBe(true);
    expect(
      isTripCurrencyChangeSafe({ activeExpenseCount: 1, nonCancelledSettlementCount: 0 })
    ).toBe(false);
    expect(
      isTripCurrencyChangeSafe({ activeExpenseCount: 0, nonCancelledSettlementCount: 1 })
    ).toBe(false);
  });
});

describe("Member & invitation validation schemas", () => {
  it("validates invitation creation and member action inputs", () => {
    expect(
      createTripInviteFormSchema.parse({
        tripId: TRIP_ID,
        inviteEmail: "  RIYA@Example.com ",
        expiresInHours: "72",
      })
    ).toEqual({
      tripId: TRIP_ID,
      inviteEmail: "riya@example.com",
      expiresInHours: 72,
    });

    expect(
      createTripInviteFormSchema.safeParse({
        tripId: TRIP_ID,
        expiresInHours: 0,
      }).success
    ).toBe(false);

    expect(
      setMemberRoleSchema.safeParse({
        tripId: TRIP_ID,
        targetUserId: USER_ID,
        role: "admin",
      }).success
    ).toBe(true);

    expect(
      leaveOrRemoveMemberSchema.safeParse({
        tripId: TRIP_ID,
        targetUserId: USER_ID,
        reason: "Left early on Day 5",
      }).success
    ).toBe(true);
  });
});

describe("Activity log formatting", () => {
  it("formats server-side activity events cleanly without exposing sensitive details", () => {
    const joined = formatActivitySummary({
      id: "1",
      tripId: TRIP_ID,
      actorId: USER_ID,
      actorName: "Neha",
      action: "member.joined",
      entityType: "trip_member",
      entityId: USER_ID,
      metadata: {},
      createdAt: "2026-12-04T09:00:00Z",
    });
    expect(joined.title).toBe("Member joined");
    expect(joined.detail).toContain("Neha");

    const roleUpdated = formatActivitySummary({
      id: "2",
      tripId: TRIP_ID,
      actorId: USER_ID,
      actorName: "Aman",
      action: "member.role_updated",
      entityType: "trip_member",
      entityId: USER_ID,
      metadata: { role: "admin" },
      createdAt: "2026-12-04T10:00:00Z",
    });
    expect(roleUpdated.detail).toContain("admin");
  });
});
