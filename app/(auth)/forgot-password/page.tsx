import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { ForgotPasswordForm } from "@/components/auth/password-reset-forms";
import { BrandLogo } from "@/components/shared/brand-logo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { isSupabaseConfigured } from "@/lib/config/env";

export const metadata: Metadata = {
  title: "Forgot Password",
  robots: { index: false, follow: false },
};

export default function ForgotPasswordPage() {
  const supabaseConfigured = isSupabaseConfigured();

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[var(--background)] px-4 py-10">
      <div className="w-full max-w-md space-y-6">
        <div className="flex items-center justify-between">
          <BrandLogo variant="light" href="/" />
          <Link href="/login">
            <Button variant="ghost" size="sm" className="gap-1.5">
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Back to Sign In</span>
            </Button>
          </Link>
        </div>

        <Card>
          <CardHeader>
            <h1 className="text-xl font-semibold tracking-tight text-slate-900">
              Reset your password
            </h1>
            <CardDescription>
              Enter your registered email address and we will send a secure recovery link.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ForgotPasswordForm supabaseConfigured={supabaseConfigured} />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
