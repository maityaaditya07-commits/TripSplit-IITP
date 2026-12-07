import { z } from "zod";
import { emailSchema } from "@/lib/validations/auth";
import { uuidSchema } from "@/lib/validations/common";

export const memberRoleSchema = z.enum(["admin", "member"]);

export const setMemberRoleSchema = z.object({
  tripId: uuidSchema,
  targetUserId: uuidSchema,
  role: memberRoleSchema,
});

export const leaveOrRemoveMemberSchema = z.object({
  tripId: uuidSchema,
  targetUserId: uuidSchema.optional(),
  reason: z.string().trim().max(300, "Reason must be at most 300 characters.").optional(),
});

export const rejoinMemberSchema = z.object({
  tripId: uuidSchema,
  targetUserId: uuidSchema,
});

export const createTripInviteFormSchema = z.object({
  tripId: uuidSchema,
  inviteEmail: z
    .string()
    .trim()
    .optional()
    .transform((val) => (val && val.length > 0 ? val : undefined))
    .pipe(emailSchema.optional()),
  expiresInHours: z.coerce
    .number()
    .int("Expiration hours must be a whole number.")
    .min(1, "Minimum expiration is 1 hour.")
    .max(24 * 30, "Maximum expiration is 30 days (720 hours).")
    .default(168),
});

export const revokeTripInviteSchema = z.object({
  tripId: uuidSchema,
  inviteId: uuidSchema,
});

export const transferTripOwnershipSchema = z.object({
  tripId: uuidSchema,
  newOwnerId: uuidSchema,
});
