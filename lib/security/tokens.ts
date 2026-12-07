import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { emailSchema } from "@/lib/validations/auth";
import { uuidSchema } from "@/lib/validations/common";

export const createInviteInputSchema = z.object({
  tripId: uuidSchema,
  inviteEmail: emailSchema.optional().nullable(),
  expiresInHours: z
    .number()
    .int()
    .min(1)
    .max(24 * 30)
    .default(24 * 7),
});

export const rawInviteTokenSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_-]{32,128}$/, "Invalid invitation token format.");

/**
 * Generates a cryptographically strong URL-safe token (256 bits of entropy)
 * alongside its SHA-256 hex digest. Only the hash is stored in PostgreSQL.
 */
export function generateInvitationTokenPair(): { rawToken: string; tokenHash: string } {
  const rawToken = randomBytes(32).toString("base64url");
  const tokenHash = hashInvitationToken(rawToken);
  return { rawToken, tokenHash };
}

export function hashInvitationToken(rawToken: string): string {
  return createHash("sha256").update(rawToken, "utf8").digest("hex");
}

export function verifyInvitationTokenHash(rawToken: string, storedHexHash: string): boolean {
  if (!/^[a-f0-9]{64}$/i.test(storedHexHash)) {
    return false;
  }
  const computed = Buffer.from(hashInvitationToken(rawToken), "hex");
  const expected = Buffer.from(storedHexHash, "hex");
  if (computed.length !== expected.length) {
    return false;
  }
  return timingSafeEqual(computed, expected);
}
