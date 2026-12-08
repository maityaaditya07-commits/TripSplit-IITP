import { headers } from "next/headers";
import { isSupabaseConfigured, publicEnv } from "@/lib/config/env";
import { AppError, mapDatabaseError } from "@/lib/errors/db-error";
import {
  OTP_SEND_LIMIT,
  OTP_VERIFY_LIMIT,
  otpSendLimiter,
  otpVerifyLimiter,
} from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  emailLoginSchema,
  emailSignupSchema,
  forgotPasswordSchema,
  phoneOtpRequestSchema,
  phoneOtpVerifySchema,
  profileUpdateSchema,
  resetPasswordSchema,
  sanitizeRedirectPath,
} from "@/lib/validations/auth";

export interface ActionResult<T = undefined> {
  ok: boolean;
  message: string;
  data?: T;
}

function ensureConfiguredOrError(): ActionResult | null {
  if (!isSupabaseConfigured()) {
    return {
      ok: false,
      message:
        "Supabase credentials are not configured yet. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY to .env.local.",
    };
  }
  return null;
}

async function getAppOrigin(): Promise<string> {
  try {
    const h = await headers();
    const host = h.get("x-forwarded-host")?.split(",")[0]?.trim() || h.get("host")?.trim();
    if (host) {
      const proto =
        h.get("x-forwarded-proto")?.split(",")[0]?.trim() ||
        (host.startsWith("localhost") || host.startsWith("127.0.0.1") ? "http" : "https");
      return `${proto}://${host}`;
    }
  } catch {
    // Outside a Next.js request context (e.g., unit tests), fall back to NEXT_PUBLIC_APP_URL.
  }
  return publicEnv.NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
}

export async function signInWithEmailService(input: {
  email: string;
  password: string;
}): Promise<ActionResult> {
  const configErr = ensureConfiguredOrError();
  if (configErr) return configErr;

  const parsed = emailLoginSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? "Invalid login credentials." };
  }

  try {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.signInWithPassword({
      email: parsed.data.email,
      password: parsed.data.password,
    });
    if (error) {
      throw mapDatabaseError(error, "Unable to sign in with email and password.");
    }
    return { ok: true, message: "Signed in successfully." };
  } catch (err) {
    const mapped = mapDatabaseError(err, "Unable to sign in.");
    return { ok: false, message: mapped.message };
  }
}

export async function signUpWithEmailService(input: {
  fullName: string;
  email: string;
  password: string;
  next?: string;
}): Promise<ActionResult<{ needsEmailVerification: boolean }>> {
  const configErr = ensureConfiguredOrError();
  if (configErr) return { ok: false, message: configErr.message };

  const parsed = emailSignupSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? "Invalid signup details." };
  }

  try {
    const supabase = await createSupabaseServerClient();
    const safeNext = sanitizeRedirectPath(input.next, "/dashboard");
    const appOrigin = await getAppOrigin();
    const emailRedirectTo = `${appOrigin}/auth/callback?next=${encodeURIComponent(safeNext)}`;

    const { data, error } = await supabase.auth.signUp({
      email: parsed.data.email,
      password: parsed.data.password,
      options: {
        emailRedirectTo,
        data: {
          full_name: parsed.data.fullName,
        },
      },
    });

    if (error) {
      throw mapDatabaseError(error, "Unable to create your account.");
    }

    const needsEmailVerification = !data.session;
    return {
      ok: true,
      message: needsEmailVerification
        ? "Account created! Check your inbox to verify your email before signing in."
        : "Account created and signed in.",
      data: { needsEmailVerification },
    };
  } catch (err) {
    const mapped = mapDatabaseError(err, "Unable to create your account.");
    return { ok: false, message: mapped.message };
  }
}

export async function requestPasswordResetService(input: { email: string }): Promise<ActionResult> {
  const configErr = ensureConfiguredOrError();
  if (configErr) return configErr;

  const parsed = forgotPasswordSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "Enter a valid email address.",
    };
  }

  try {
    const supabase = await createSupabaseServerClient();
    const appOrigin = await getAppOrigin();
    const redirectTo = `${appOrigin}/auth/callback?next=${encodeURIComponent("/reset-password")}`;
    const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email, {
      redirectTo,
    });
    if (error) {
      throw mapDatabaseError(error, "Unable to initiate password reset.");
    }
    return {
      ok: true,
      message: "If an account exists for that email, a password reset link has been sent.",
    };
  } catch (err) {
    const mapped = mapDatabaseError(err, "Unable to initiate password reset.");
    return { ok: false, message: mapped.message };
  }
}

export async function updatePasswordService(input: {
  password: string;
  confirmPassword: string;
}): Promise<ActionResult> {
  const configErr = ensureConfiguredOrError();
  if (configErr) return configErr;

  const parsed = resetPasswordSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? "Invalid password." };
  }

  try {
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      throw new AppError(
        "UNAUTHENTICATED",
        "Your reset session has expired. Request a new link.",
        401
      );
    }

    const { error } = await supabase.auth.updateUser({
      password: parsed.data.password,
    });
    if (error) {
      throw mapDatabaseError(error, "Unable to update password.");
    }
    return { ok: true, message: "Password updated successfully." };
  } catch (err) {
    const mapped = mapDatabaseError(err, "Unable to update password.");
    return { ok: false, message: mapped.message };
  }
}

export async function requestPhoneOtpService(input: {
  phone: string;
  clientKey?: string;
}): Promise<ActionResult<{ retryAfterSeconds?: number }>> {
  const configErr = ensureConfiguredOrError();
  if (configErr) return { ok: false, message: configErr.message };

  const parsed = phoneOtpRequestSchema.safeParse({ phone: input.phone });
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? "Invalid phone number." };
  }

  const rateKey = `send:${parsed.data.phone}:${input.clientKey ?? "default"}`;
  const limit = otpSendLimiter.check(rateKey, OTP_SEND_LIMIT);
  if (!limit.allowed) {
    return {
      ok: false,
      message: `Please wait ${limit.retryAfterSeconds}s before requesting another OTP.`,
      data: { retryAfterSeconds: limit.retryAfterSeconds },
    };
  }

  try {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.signInWithOtp({
      phone: parsed.data.phone,
      options: {
        shouldCreateUser: true,
      },
    });
    if (error) {
      throw mapDatabaseError(
        error,
        "Unable to send SMS verification code. Verify SMS provider settings in Supabase."
      );
    }
    return {
      ok: true,
      message: "Verification code sent via SMS.",
      data: { retryAfterSeconds: 60 },
    };
  } catch (err) {
    const mapped = mapDatabaseError(err, "Unable to send SMS verification code.");
    return { ok: false, message: mapped.message };
  }
}

export async function verifyPhoneOtpService(input: {
  phone: string;
  token: string;
  clientKey?: string;
}): Promise<ActionResult> {
  const configErr = ensureConfiguredOrError();
  if (configErr) return configErr;

  const parsed = phoneOtpVerifySchema.safeParse({ phone: input.phone, token: input.token });
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? "Invalid OTP code." };
  }

  const rateKey = `verify:${parsed.data.phone}:${input.clientKey ?? "default"}`;
  const limit = otpVerifyLimiter.check(rateKey, OTP_VERIFY_LIMIT);
  if (!limit.allowed) {
    return {
      ok: false,
      message: `Too many invalid attempts. Wait ${limit.retryAfterSeconds}s before trying again.`,
    };
  }

  try {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.verifyOtp({
      phone: parsed.data.phone,
      token: parsed.data.token,
      type: "sms",
    });

    if (error) {
      throw mapDatabaseError(error, "Verification code is invalid or expired.");
    }

    otpVerifyLimiter.reset(rateKey);
    return { ok: true, message: "Phone verified and signed in." };
  } catch (err) {
    const mapped = mapDatabaseError(err, "Verification code is invalid or expired.");
    return { ok: false, message: mapped.message };
  }
}

export async function updateProfileService(input: { fullName: string }): Promise<ActionResult> {
  const configErr = ensureConfiguredOrError();
  if (configErr) return configErr;

  const parsed = profileUpdateSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? "Invalid profile details." };
  }

  try {
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      throw new AppError("UNAUTHENTICATED", "Sign in to update your profile.", 401);
    }

    const { data: savedProfile, error } = await supabase
      .from("profiles")
      .upsert({ id: user.id, full_name: parsed.data.fullName }, { onConflict: "id" })
      .select("id")
      .single();

    if (error || !savedProfile) {
      throw mapDatabaseError(error, "Unable to update profile.");
    }
    return { ok: true, message: "Profile updated." };
  } catch (err) {
    const mapped = mapDatabaseError(err, "Unable to update profile.");
    return { ok: false, message: mapped.message };
  }
}

export async function signOutService(): Promise<ActionResult> {
  if (!isSupabaseConfigured()) {
    return { ok: true, message: "Signed out." };
  }

  try {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.signOut();
    if (error) {
      throw mapDatabaseError(error, "Unable to sign out.");
    }
    return { ok: true, message: "Signed out cleanly." };
  } catch (err) {
    const mapped = mapDatabaseError(err, "Unable to sign out.");
    return { ok: false, message: mapped.message };
  }
}
