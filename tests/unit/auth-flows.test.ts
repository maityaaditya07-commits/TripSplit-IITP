import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockSignInWithPassword = vi.fn();
const mockSignUp = vi.fn();
const mockResetPasswordForEmail = vi.fn();
const mockSignInWithOtp = vi.fn();
const mockVerifyOtp = vi.fn();
const mockSignOut = vi.fn();
const mockGetUser = vi.fn();
const mockExchangeCodeForSession = vi.fn();

vi.mock("@/lib/config/env", () => ({
  isSupabaseConfigured: () => true,
  publicEnv: {
    NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
    NEXT_PUBLIC_APP_URL: "http://localhost:3000",
  },
}));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    auth: {
      signInWithPassword: mockSignInWithPassword,
      signUp: mockSignUp,
      resetPasswordForEmail: mockResetPasswordForEmail,
      signInWithOtp: mockSignInWithOtp,
      verifyOtp: mockVerifyOtp,
      signOut: mockSignOut,
      getUser: mockGetUser,
      exchangeCodeForSession: mockExchangeCodeForSession,
    },
  }),
}));

describe("Auth Service & Callback Flows", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("surfaces unconfirmed email and invalid credentials distinctly on login", async () => {
    const { signInWithEmailService } = await import("@/services/auth.service");

    mockSignInWithPassword.mockResolvedValueOnce({
      error: { code: "email_not_confirmed", message: "Email not confirmed" },
    });
    const unconfirmed = await signInWithEmailService({
      email: "user@tripsplit.app",
      password: "Password123!",
    });
    expect(unconfirmed.ok).toBe(false);
    expect(unconfirmed.message).toMatch(/verify your email/i);

    mockSignInWithPassword.mockResolvedValueOnce({
      error: { code: "invalid_credentials", message: "Invalid login credentials" },
    });
    const wrongCreds = await signInWithEmailService({
      email: "user@tripsplit.app",
      password: "WrongPassword123!",
    });
    expect(wrongCreds.ok).toBe(false);
    expect(wrongCreds.message).toBe("Incorrect email or password.");
  });

  it("surfaces phone provider configuration error distinctly from expired OTP", async () => {
    const { requestPhoneOtpService, verifyPhoneOtpService } =
      await import("@/services/auth.service");

    mockSignInWithOtp.mockResolvedValueOnce({
      error: { code: "phone_provider_disabled", message: "Unsupported phone provider" },
    });
    const sendRes = await requestPhoneOtpService({
      phone: "+919876543210",
      clientKey: "test-client-1",
    });
    expect(sendRes.ok).toBe(false);
    expect(sendRes.message).toMatch(/not enabled/i);

    mockVerifyOtp.mockResolvedValueOnce({
      error: { code: "otp_expired", message: "Token has expired or is invalid" },
    });
    const verifyRes = await verifyPhoneOtpService({
      phone: "+919876543210",
      token: "123456",
      clientKey: "test-client-1",
    });
    expect(verifyRes.ok).toBe(false);
    expect(verifyRes.message).toMatch(/invalid or has expired/i);
  });

  it("surfaces disabled provider and cancellation errors on /auth/callback", async () => {
    const { GET } = await import("@/app/auth/callback/route");

    const disabledReq = new NextRequest(
      "http://localhost:3000/auth/callback?error=server_error&error_description=Unsupported+provider%3A+provider+is+not+enabled"
    );
    const disabledRes = await GET(disabledReq);
    expect(disabledRes.status).toBe(307);
    expect(disabledRes.headers.get("location")).toBe(
      "http://localhost:3000/login?error=oauth_provider_disabled"
    );

    const cancelledReq = new NextRequest("http://localhost:3000/auth/callback?error=access_denied");
    const cancelledRes = await GET(cancelledReq);
    expect(cancelledRes.headers.get("location")).toBe(
      "http://localhost:3000/login?error=oauth_cancelled"
    );

    mockExchangeCodeForSession.mockResolvedValueOnce({ error: null });
    const okReq = new NextRequest(
      "http://localhost:3000/auth/callback?code=pkce_code_123&next=%2Freset-password"
    );
    const okRes = await GET(okReq);
    expect(okRes.headers.get("location")).toBe("http://localhost:3000/reset-password");
  });

  it("supports signOut cleanly", async () => {
    const { signOutService } = await import("@/services/auth.service");
    mockSignOut.mockResolvedValueOnce({ error: null });
    const res = await signOutService();
    expect(res.ok).toBe(true);
  });
});
