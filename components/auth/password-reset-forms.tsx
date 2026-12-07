"use client";

import * as React from "react";
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { requestPasswordResetAction, updatePasswordAction } from "@/app/(auth)/actions";
import { StageNotice } from "@/components/shared/stage-notice";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export function ForgotPasswordForm({ supabaseConfigured }: { supabaseConfigured: boolean }) {
  const [email, setEmail] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{
    type: "error" | "success";
    message: string;
  } | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!supabaseConfigured) return;

    setLoading(true);
    setFeedback(null);
    try {
      const res = await requestPasswordResetAction({ email });
      setFeedback({ type: res.ok ? "success" : "error", message: res.message });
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
          description="Password recovery emails are unavailable while workspace sync is disconnected."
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
          <span>{feedback.message}</span>
        </div>
      ) : null}

      <form onSubmit={onSubmit} className="space-y-3.5">
        <div className="space-y-1.5">
          <label htmlFor="forgot-email" className="text-sm font-medium text-slate-800">
            Account Email
          </label>
          <Input
            id="forgot-email"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={!supabaseConfigured || loading}
            required
          />
        </div>
        <Button type="submit" className="w-full" disabled={!supabaseConfigured || loading}>
          {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
          <span>Send Reset Link</span>
        </Button>
      </form>
    </div>
  );
}

export function ResetPasswordForm({ supabaseConfigured }: { supabaseConfigured: boolean }) {
  const router = useRouter();
  const [password, setPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{
    type: "error" | "success";
    message: string;
  } | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!supabaseConfigured) return;

    setLoading(true);
    setFeedback(null);
    try {
      const res = await updatePasswordAction({ password, confirmPassword });
      setFeedback({ type: res.ok ? "success" : "error", message: res.message });
      if (res.ok) {
        window.setTimeout(() => {
          router.push("/dashboard");
          router.refresh();
        }, 800);
      }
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
          description="Account password updates are unavailable while workspace sync is disconnected."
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
          <span>{feedback.message}</span>
        </div>
      ) : null}

      <form onSubmit={onSubmit} className="space-y-3.5">
        <div className="space-y-1.5">
          <label htmlFor="new-password" className="text-sm font-medium text-slate-800">
            New Password
          </label>
          <Input
            id="new-password"
            type="password"
            autoComplete="new-password"
            placeholder="Minimum 8 characters"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={!supabaseConfigured || loading}
            required
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="confirm-new-password" className="text-sm font-medium text-slate-800">
            Confirm Password
          </label>
          <Input
            id="confirm-new-password"
            type="password"
            autoComplete="new-password"
            placeholder="Re-enter password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            disabled={!supabaseConfigured || loading}
            required
          />
        </div>
        <Button type="submit" className="w-full" disabled={!supabaseConfigured || loading}>
          {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
          <span>Update Password</span>
        </Button>
      </form>
    </div>
  );
}
