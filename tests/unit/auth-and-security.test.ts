import { describe, expect, it } from "vitest";
import { isSupabaseConfigured, requireSupabasePublicEnv } from "@/lib/config/env";
import { mapDatabaseError } from "@/lib/errors/db-error";
import { MemoryRateLimiter, OTP_SEND_LIMIT, OTP_VERIFY_LIMIT } from "@/lib/security/rate-limit";
import {
  generateInvitationTokenPair,
  hashInvitationToken,
  rawInviteTokenSchema,
  verifyInvitationTokenHash,
} from "@/lib/security/tokens";
import {
  e164PhoneSchema,
  emailLoginSchema,
  emailSignupSchema,
  phoneOtpVerifySchema,
  sanitizeRedirectPath,
} from "@/lib/validations/auth";

describe("Environment & configuration validation", () => {
  it("reports Supabase unconfigured safely when env vars are blank", () => {
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL) {
      expect(isSupabaseConfigured()).toBe(false);
      expect(() => requireSupabasePublicEnv()).toThrow(/Supabase is not configured/i);
    } else {
      expect(isSupabaseConfigured()).toBe(true);
    }
  });
});

describe("Authentication & phone validation", () => {
  it("normalizes and accepts valid international E.164 numbers", () => {
    expect(e164PhoneSchema.parse("+91 98765-43210")).toBe("+919876543210");
    expect(e164PhoneSchema.parse("+1 (415) 555-2671")).toBe("+14155552671");
  });

  it("rejects malformed or non-international phone numbers", () => {
    expect(e164PhoneSchema.safeParse("9876543210").success).toBe(false);
    expect(e164PhoneSchema.safeParse("+0123456789").success).toBe(false);
    expect(e164PhoneSchema.safeParse("+91abc").success).toBe(false);
  });

  it("validates 6-digit OTP and email auth schemas", () => {
    expect(
      phoneOtpVerifySchema.safeParse({ phone: "+919876543210", token: "123456" }).success
    ).toBe(true);
    expect(phoneOtpVerifySchema.safeParse({ phone: "+919876543210", token: "12ab" }).success).toBe(
      false
    );
    expect(
      emailSignupSchema.safeParse({
        fullName: "Aman Sharma",
        email: "AMAN@Example.com ",
        password: "StrongPassword123!",
      }).success
    ).toBe(true);
    expect(emailLoginSchema.safeParse({ email: "bad", password: "123" }).success).toBe(false);
  });

  it("blocks open-redirect payloads on next redirect parameter", () => {
    expect(sanitizeRedirectPath("/trips/123?tab=expenses")).toBe("/trips/123?tab=expenses");
    expect(sanitizeRedirectPath("//evil.example.com")).toBe("/dashboard");
    expect(sanitizeRedirectPath("https://evil.example.com/phish")).toBe("/dashboard");
    expect(sanitizeRedirectPath("/\\evil.example.com")).toBe("/dashboard");
    expect(sanitizeRedirectPath(undefined)).toBe("/dashboard");
  });
});

describe("Cryptographic invitation tokens", () => {
  it("generates high-entropy URL-safe tokens and matches SHA-256 hashes only", () => {
    const { rawToken, tokenHash } = generateInvitationTokenPair();
    expect(rawInviteTokenSchema.safeParse(rawToken).success).toBe(true);
    expect(tokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(rawToken).not.toBe(tokenHash);
    expect(hashInvitationToken(rawToken)).toBe(tokenHash);
    expect(verifyInvitationTokenHash(rawToken, tokenHash)).toBe(true);
    expect(verifyInvitationTokenHash(`${rawToken}x`, tokenHash)).toBe(false);
  });
});

describe("OTP abuse protection & rate limiting", () => {
  it("enforces resend cooldown and max requests per window", () => {
    const limiter = new MemoryRateLimiter();
    const start = 1_700_000_000_000;

    expect(limiter.check("phone:+919876543210", OTP_SEND_LIMIT, start).allowed).toBe(true);
    // Immediate retry violates 60s cooldown
    const tooSoon = limiter.check("phone:+919876543210", OTP_SEND_LIMIT, start + 10_000);
    expect(tooSoon.allowed).toBe(false);
    expect(tooSoon.retryAfterSeconds).toBeGreaterThanOrEqual(50);

    // Exhaust remaining 4 requests spaced >60s apart
    for (let i = 1; i <= 4; i++) {
      expect(limiter.check("phone:+919876543210", OTP_SEND_LIMIT, start + i * 65_000).allowed).toBe(
        true
      );
    }

    // 6th request within 15 minutes is blocked
    const blocked = limiter.check("phone:+919876543210", OTP_SEND_LIMIT, start + 5 * 65_000);
    expect(blocked.allowed).toBe(false);
  });

  it("blocks brute-force OTP verification after 5 attempts and resets on success", () => {
    const limiter = new MemoryRateLimiter();
    const now = 1_700_000_000_000;

    for (let i = 0; i < 5; i++) {
      expect(limiter.check("verify:+919876543210", OTP_VERIFY_LIMIT, now + i * 1000).allowed).toBe(
        true
      );
    }
    expect(limiter.check("verify:+919876543210", OTP_VERIFY_LIMIT, now + 6000).allowed).toBe(false);

    limiter.reset("verify:+919876543210");
    expect(limiter.check("verify:+919876543210", OTP_VERIFY_LIMIT, now + 7000).allowed).toBe(true);
  });
});

describe("Database error sanitization", () => {
  it("maps PostgreSQL errors to safe user messages without leaking schema details", () => {
    const rlsErr = mapDatabaseError({
      code: "42501",
      message: "new row violates row-level security policy for table expenses",
    });
    expect(rlsErr.code).toBe("FORBIDDEN");
    expect(rlsErr.message).not.toContain("expenses");

    const expiredErr = mapDatabaseError({ code: "P0001", message: "invitation expired" });
    expect(expiredErr.status).toBe(410);
  });

  it("distinguishes provider config errors, invalid credentials, unconfirmed email, expired OTP, and network errors", () => {
    const providerErr = mapDatabaseError({
      code: "phone_provider_disabled",
      message: "Unsupported phone provider",
    });
    expect(providerErr.code).toBe("CONFIG_MISSING");
    expect(providerErr.message).toMatch(/not enabled/i);

    const oauthProviderErr = mapDatabaseError({
      message: "Unsupported provider: provider is not enabled",
    });
    expect(oauthProviderErr.code).toBe("CONFIG_MISSING");

    const invalidCreds = mapDatabaseError({
      code: "invalid_credentials",
      message: "Invalid login credentials",
    });
    expect(invalidCreds.code).toBe("UNAUTHENTICATED");
    expect(invalidCreds.message).toBe("Incorrect email or password.");

    const unconfirmed = mapDatabaseError({
      code: "email_not_confirmed",
      message: "Email not confirmed",
    });
    expect(unconfirmed.code).toBe("UNAUTHENTICATED");
    expect(unconfirmed.message).toMatch(/verify your email/i);

    const expiredOtp = mapDatabaseError({
      code: "otp_expired",
      message: "Token has expired or is invalid",
    });
    expect(expiredOtp.code).toBe("VALIDATION_ERROR");
    expect(expiredOtp.message).toMatch(/invalid or has expired/i);

    const networkErr = mapDatabaseError({
      message: "TypeError: fetch failed (ECONNREFUSED)",
    });
    expect(networkErr.code).toBe("AUTH_PROVIDER_ERROR");
    expect(networkErr.status).toBe(503);
  });
});
