"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, Loader2, Mail, Phone, ShieldAlert } from "lucide-react";
import {
  requestPhoneOtpAction,
  signInWithEmailAction,
  signUpWithEmailAction,
  verifyPhoneOtpAction,
} from "@/app/(auth)/actions";
import { StageNotice } from "@/components/shared/stage-notice";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { sanitizeRedirectPath } from "@/lib/validations/auth";

type AuthTab = "email" | "phone";

const ERROR_MESSAGES: Record<string, string> = {
  supabase_not_configured: "Sign-in service is currently unavailable. Please try again later.",
  oauth_cancelled: "Google sign-in was cancelled before completion.",
  oauth_provider_disabled:
    "Google sign-in is not enabled on this Supabase project. Enable Google in Supabase Dashboard → Authentication → Providers.",
  oauth_failed: "Google sign-in failed. Verify your Google OAuth credentials in Supabase.",
  oauth_exchange_failed: "Could not establish a session from the OAuth callback. Please try again.",
  missing_auth_code: "Authentication callback was missing an authorization code.",
  invalid_verification_link: "The verification link is invalid or malformed.",
  verification_link_expired: "The verification link has expired. Request a fresh one.",
};

export function AuthPanel({
  mode,
  supabaseConfigured,
  initialErrorCode,
  nextPath,
}: {
  mode: "login" | "signup";
  supabaseConfigured: boolean;
  initialErrorCode?: string;
  nextPath?: string;
}) {
  const router = useRouter();
  const safeNext = sanitizeRedirectPath(nextPath, "/dashboard");

  const [tab, setTab] = React.useState<AuthTab>("email");
  const [loading, setLoading] = React.useState(false);
  const [googleLoading, setGoogleLoading] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{
    type: "error" | "success";
    message: string;
  } | null>(() =>
    initialErrorCode
      ? {
          type: "error",
          message:
            ERROR_MESSAGES[initialErrorCode] ??
            "Authentication could not be completed. Please try again.",
        }
      : null
  );

  // Email fields
  const [fullName, setFullName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");

  // Phone OTP fields
  const [phone, setPhone] = React.useState("+91");
  const [otpSent, setOtpSent] = React.useState(false);
  const [otpToken, setOtpToken] = React.useState("");
  const [cooldown, setCooldown] = React.useState(0);

  React.useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  async function handleGoogleAuth() {
    if (!supabaseConfigured) {
      setFeedback({
        type: "error",
        message:
          "Configure NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY first.",
      });
      return;
    }

    setFeedback(null);
    setGoogleLoading(true);
    try {
      const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
      const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
      if (supabaseUrl && supabaseKey) {
        try {
          const settingsRes = await fetch(`${supabaseUrl.replace(/\/$/, "")}/auth/v1/settings`, {
            headers: { apikey: supabaseKey },
            signal: AbortSignal.timeout(3000),
          });
          if (settingsRes.ok) {
            const settings = (await settingsRes.json()) as {
              external?: Record<string, boolean>;
            };
            if (settings.external && settings.external.google === false) {
              setFeedback({
                type: "error",
                message:
                  ERROR_MESSAGES.oauth_provider_disabled ??
                  "Google sign-in is not enabled on this Supabase project.",
              });
              setGoogleLoading(false);
              return;
            }
          }
        } catch {
          // If pre-flight settings check times out or fails, proceed with standard OAuth redirect.
        }
      }

      const supabase = createSupabaseBrowserClient();
      const redirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent(safeNext)}`;
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo,
          queryParams: {
            prompt: "select_account",
          },
        },
      });
      if (error) {
        setFeedback({
          type: "error",
          message: error.message || "Unable to start Google sign-in.",
        });
        setGoogleLoading(false);
      }
    } catch {
      setFeedback({
        type: "error",
        message: "Unable to connect to Google authentication provider.",
      });
      setGoogleLoading(false);
    }
  }

  async function handleEmailSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!supabaseConfigured) return;

    setFeedback(null);
    setLoading(true);
    try {
      if (mode === "login") {
        const res = await signInWithEmailAction({ email, password });
        if (!res.ok) {
          setFeedback({ type: "error", message: res.message });
          return;
        }
        router.push(safeNext);
        router.refresh();
      } else {
        const res = await signUpWithEmailAction({ fullName, email, password, next: safeNext });
        if (!res.ok) {
          setFeedback({ type: "error", message: res.message });
          return;
        }
        if (res.data?.needsEmailVerification) {
          setFeedback({ type: "success", message: res.message });
        } else {
          router.push(safeNext);
          router.refresh();
        }
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleSendOtp(e: React.FormEvent) {
    e.preventDefault();
    if (!supabaseConfigured || cooldown > 0) return;

    setFeedback(null);
    setLoading(true);
    try {
      const res = await requestPhoneOtpAction({ phone });
      if (!res.ok) {
        if (res.data?.retryAfterSeconds) {
          setCooldown(res.data.retryAfterSeconds);
        }
        setFeedback({ type: "error", message: res.message });
        return;
      }
      setOtpSent(true);
      setCooldown(res.data?.retryAfterSeconds ?? 60);
      setFeedback({ type: "success", message: res.message });
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifyOtp(e: React.FormEvent) {
    e.preventDefault();
    if (!supabaseConfigured) return;

    setFeedback(null);
    setLoading(true);
    try {
      const res = await verifyPhoneOtpAction({ phone, token: otpToken });
      if (!res.ok) {
        setFeedback({ type: "error", message: res.message });
        return;
      }
      router.push(safeNext);
      router.refresh();
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-4">
      {!supabaseConfigured ? (
        <StageNotice
          tone="blue"
          title="Authentication Offline"
          description="Account sign-in and verification are temporarily unavailable while workspace sync is disconnected."
        />
      ) : null}

      {feedback ? (
        <div
          role="alert"
          className={cn(
            "flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm",
            feedback.type === "error"
              ? "border-red-200 bg-red-50 text-red-900"
              : "border-emerald-200 bg-emerald-50 text-emerald-900"
          )}
        >
          {feedback.type === "error" ? (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
          )}
          <span className="min-w-0 leading-relaxed">{feedback.message}</span>
        </div>
      ) : null}

      {/* Google OAuth Button */}
      <Button
        type="button"
        variant="outline"
        className="w-full gap-2.5"
        disabled={!supabaseConfigured || googleLoading || loading}
        onClick={handleGoogleAuth}
      >
        {googleLoading ? (
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        ) : (
          <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="#4285F4"
              d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
            />
            <path
              fill="#34A853"
              d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.09.73-2.48 1.16-4.22 1.16-3.24 0-5.99-2.19-6.97-5.13H1.04v3.14C3.05 21.14 7.21 24 12 24Z"
            />
            <path
              fill="#FBBC05"
              d="M5.03 14.02A7.18 7.18 0 0 1 4.65 12c0-.7.13-1.38.38-2.02V6.84H1.04A11.98 11.98 0 0 0 0 12c0 1.94.46 3.77 1.04 5.16l3.99-3.14Z"
            />
            <path
              fill="#EA4335"
              d="M12 4.75c1.8 0 3.41.62 4.68 1.83l3.51-3.51C18.07 1.19 15.3 0 12 0 7.21 0 3.05 2.86 1.04 6.84l3.99 3.14C6.01 6.94 8.76 4.75 12 4.75Z"
            />
          </svg>
        )}
        <span>Continue with Google</span>
      </Button>

      <div className="relative flex items-center py-1">
        <div className="flex-1 border-t border-slate-200" />
        <span className="px-3 text-[11px] font-medium tracking-wider text-slate-400 uppercase">
          or use
        </span>
        <div className="flex-1 border-t border-slate-200" />
      </div>

      {/* Method Switcher */}
      <div
        role="tablist"
        aria-label="Authentication method"
        className="grid grid-cols-2 rounded-lg bg-slate-100 p-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === "email"}
          onClick={() => {
            setTab("email");
            setFeedback(null);
          }}
          className={cn(
            "inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
            tab === "email"
              ? "bg-white text-slate-900 shadow-xs"
              : "text-slate-600 hover:text-slate-900"
          )}
        >
          <Mail className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Email</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "phone"}
          onClick={() => {
            setTab("phone");
            setFeedback(null);
          }}
          className={cn(
            "inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
            tab === "phone"
              ? "bg-white text-slate-900 shadow-xs"
              : "text-slate-600 hover:text-slate-900"
          )}
        >
          <Phone className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Phone OTP</span>
        </button>
      </div>

      {tab === "email" ? (
        <form onSubmit={handleEmailSubmit} className="space-y-3.5">
          {mode === "signup" ? (
            <div className="space-y-1.5">
              <label htmlFor="auth-fullname" className="text-sm font-medium text-slate-800">
                Full Name
              </label>
              <Input
                id="auth-fullname"
                autoComplete="name"
                placeholder="Aman Sharma"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                disabled={!supabaseConfigured || loading}
                required
              />
            </div>
          ) : null}

          <div className="space-y-1.5">
            <label htmlFor="auth-email" className="text-sm font-medium text-slate-800">
              Email
            </label>
            <Input
              id="auth-email"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={!supabaseConfigured || loading}
              required
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="auth-password" className="text-sm font-medium text-slate-800">
                Password
              </label>
              {mode === "login" ? (
                <Link
                  href="/forgot-password"
                  className="text-xs font-medium text-blue-600 hover:underline"
                >
                  Forgot password?
                </Link>
              ) : null}
            </div>
            <Input
              id="auth-password"
              type="password"
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              placeholder={mode === "signup" ? "Minimum 8 characters" : "••••••••"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={!supabaseConfigured || loading}
              required
            />
          </div>

          <Button type="submit" className="w-full" disabled={!supabaseConfigured || loading}>
            {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
            <span>{mode === "login" ? "Sign In with Email" : "Create Account"}</span>
          </Button>
        </form>
      ) : (
        <div className="space-y-3.5">
          <form onSubmit={handleSendOtp} className="space-y-3">
            <div className="space-y-1.5">
              <label htmlFor="auth-phone" className="text-sm font-medium text-slate-800">
                Mobile Number (International E.164)
              </label>
              <Input
                id="auth-phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                placeholder="+919876543210"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                disabled={!supabaseConfigured || loading}
                required
              />
              <p className="text-[11px] text-slate-500">
                Include country code (e.g. <span className="font-mono">+91</span> for India).
                Requires Supabase SMS provider (Twilio / MSG91 + DLT).
              </p>
            </div>

            <Button
              type="submit"
              variant={otpSent ? "outline" : "default"}
              className="w-full"
              disabled={!supabaseConfigured || loading || cooldown > 0}
            >
              {loading && !otpSent ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : null}
              <span>
                {cooldown > 0
                  ? `Resend OTP in ${cooldown}s`
                  : otpSent
                    ? "Resend OTP"
                    : "Send Verification OTP"}
              </span>
            </Button>
          </form>

          {otpSent ? (
            <form onSubmit={handleVerifyOtp} className="space-y-3 border-t border-slate-100 pt-3">
              <div className="space-y-1.5">
                <label htmlFor="auth-otp" className="text-sm font-medium text-slate-800">
                  6-Digit Verification Code
                </label>
                <Input
                  id="auth-otp"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  placeholder="123456"
                  value={otpToken}
                  onChange={(e) => setOtpToken(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  disabled={!supabaseConfigured || loading}
                  className="font-mono tracking-widest"
                  required
                />
              </div>
              <Button type="submit" className="w-full" disabled={!supabaseConfigured || loading}>
                {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
                <span>Verify & Sign In</span>
              </Button>
            </form>
          ) : null}

          {!supabaseConfigured ? (
            <div className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
              <ShieldAlert
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500"
                aria-hidden="true"
              />
              <span>
                SMS OTP never uses hardcoded codes; real verification runs via Supabase Phone Auth.
              </span>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
