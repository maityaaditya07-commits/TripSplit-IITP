import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { AuthPanel } from "@/components/auth/auth-panel";
import { BrandLogo } from "@/components/shared/brand-logo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { isSupabaseConfigured } from "@/lib/config/env";

export const metadata: Metadata = {
  title: "Create Account",
  robots: { index: false, follow: false },
};

async function SignupPanelLoader({
  searchParamsPromise,
}: {
  searchParamsPromise: Promise<{ error?: string; next?: string }>;
}) {
  const params = await searchParamsPromise;
  const supabaseConfigured = isSupabaseConfigured();

  return (
    <AuthPanel
      mode="signup"
      supabaseConfigured={supabaseConfigured}
      initialErrorCode={params.error}
      nextPath={params.next}
    />
  );
}

export default function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; next?: string }>;
}) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[var(--background)] px-4 py-10">
      <div className="w-full max-w-md space-y-6">
        <div className="flex items-center justify-between">
          <BrandLogo variant="light" href="/" />
          <Link href="/">
            <Button variant="ghost" size="sm" className="gap-1.5">
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Home</span>
            </Button>
          </Link>
        </div>

        <Card>
          <CardHeader>
            <h1 className="text-xl font-semibold tracking-tight text-slate-900">
              Create your TripSplit account
            </h1>
            <CardDescription>
              Collaborate on group routes and track every expense fairly.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Suspense fallback={<Skeleton className="h-72 w-full" />}>
              <SignupPanelLoader searchParamsPromise={searchParams} />
            </Suspense>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-xs text-slate-500">
              <Link href="/login" className="font-medium text-blue-600 hover:underline">
                Already have an account?
              </Link>
              <Link href="/dashboard" className="font-medium text-slate-700 hover:underline">
                Workspace Overview →
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
