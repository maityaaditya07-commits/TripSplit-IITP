import type { Metadata } from "next";
import { Suspense } from "react";
import { AlertCircle } from "lucide-react";
import { ItineraryWorkspace } from "@/components/itinerary/itinerary-workspace";
import { PageTransition } from "@/components/motion/primitives";
import { Skeleton } from "@/components/ui/skeleton";
import { getTripItineraryService } from "@/services/itinerary.service";

export const metadata: Metadata = {
  title: "Trip Itinerary",
};

export const instant = false;

async function ItineraryLoader({ paramsPromise }: { paramsPromise: Promise<{ tripId: string }> }) {
  const { tripId } = await paramsPromise;
  let data: Awaited<ReturnType<typeof getTripItineraryService>> | null = null;
  let errorMessage: string | null = null;

  try {
    data = await getTripItineraryService(tripId);
  } catch (err) {
    errorMessage = err instanceof Error ? err.message : "Unable to load this trip's itinerary.";
  }

  if (errorMessage || !data) {
    return (
      <div
        role="alert"
        className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900"
      >
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
        <span>{errorMessage ?? "Unable to load this trip's itinerary."}</span>
      </div>
    );
  }

  return <ItineraryWorkspace data={data} />;
}

export default function TripItineraryPage({ params }: { params: Promise<{ tripId: string }> }) {
  return (
    <PageTransition>
      <Suspense fallback={<Skeleton className="h-[460px] w-full rounded-xl" />}>
        <ItineraryLoader paramsPromise={params} />
      </Suspense>
    </PageTransition>
  );
}
