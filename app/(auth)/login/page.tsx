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
  title: "Sign In",
  robots: { index: false, follow: false },
};

async function LoginPanelLoader({
  searchParamsPromise,
}: {
  searchParamsPromise: Promise<{ error?: string; next?: string }>;
}) {
  const params = await searchParamsPromise;
  const supabaseConfigured = isSupabaseConfigured();

  return (
    <AuthPanel
      mode="login"
      supabaseConfigured={supabaseConfigured}
      initialErrorCode={params.error}
      nextPath={params.next}
    />
  );
}

export default function LoginPage({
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
              Sign in to TripSplit
            </h1>
            <CardDescription>
              Access your collaborative itineraries, group expenses, and settlement ledger.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Suspense fallback={<Skeleton className="h-64 w-full" />}>
              <LoginPanelLoader searchParamsPromise={searchParams} />
            </Suspense>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-xs text-slate-500">
              <Link href="/signup" className="font-medium text-blue-600 hover:underline">
                Create an account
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
