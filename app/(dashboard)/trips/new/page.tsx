import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { PageTransition } from "@/components/motion/primitives";
import { PageHeader } from "@/components/shared/page-header";
import { CreateTripForm } from "@/components/trips/create-trip-form";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getAuthenticatedUser } from "@/lib/auth/authorization";
import { isSupabaseConfigured } from "@/lib/config/env";

export const metadata: Metadata = {
  title: "Plan a Trip",
};

async function CreateTripLoader() {
  const configured = isSupabaseConfigured();
  const user = configured ? await getAuthenticatedUser() : null;

  return <CreateTripForm supabaseConfigured={configured} authenticated={Boolean(user)} />;
}

export default function NewTripPage() {
  return (
    <PageTransition className="space-y-6">
      <PageHeader
        eyebrow="Trip Setup"
        title="Plan a New Trip"
        description="Define your trip name, origin, primary destination, dates, and base currency."
        actions={
          <Link href="/trips">
            <Button variant="outline" size="sm" className="gap-1.5">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>All Trips</span>
            </Button>
          </Link>
        }
      />

      <Suspense fallback={<Skeleton className="h-96 max-w-2xl rounded-xl" />}>
        <CreateTripLoader />
      </Suspense>
    </PageTransition>
  );
}
