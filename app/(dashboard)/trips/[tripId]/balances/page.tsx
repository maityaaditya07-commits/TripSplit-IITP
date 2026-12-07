import type { Metadata } from "next";
import { Suspense } from "react";
import { AlertCircle } from "lucide-react";
import { BalancesWorkspace } from "@/components/balances/balances-workspace";
import { PageTransition } from "@/components/motion/primitives";
import { Skeleton } from "@/components/ui/skeleton";
import { getTripBalancesWorkspaceService } from "@/services/balances.service";

export const metadata: Metadata = {
  title: "Trip Balances",
};

export const instant = false;

async function BalancesLoader({ paramsPromise }: { paramsPromise: Promise<{ tripId: string }> }) {
  const { tripId } = await paramsPromise;

  let data: Awaited<ReturnType<typeof getTripBalancesWorkspaceService>> | null = null;
  let errorMessage: string | null = null;

  try {
    data = await getTripBalancesWorkspaceService(tripId);
  } catch (err) {
    errorMessage = err instanceof Error ? err.message : "Unable to load balances for this trip.";
  }

  if (errorMessage || !data) {
    return (
      <div
        role="alert"
        className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900"
      >
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
        <span>{errorMessage ?? "Unable to load balances for this trip."}</span>
      </div>
    );
  }

  return <BalancesWorkspace data={data} />;
}

export default function TripBalancesPage({ params }: { params: Promise<{ tripId: string }> }) {
  return (
    <PageTransition>
      <Suspense fallback={<Skeleton className="h-[460px] w-full rounded-xl" />}>
        <BalancesLoader paramsPromise={params} />
      </Suspense>
    </PageTransition>
  );
}
