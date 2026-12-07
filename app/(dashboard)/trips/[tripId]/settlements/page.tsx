import type { Metadata } from "next";
import { Suspense } from "react";
import { AlertCircle } from "lucide-react";
import { PageTransition } from "@/components/motion/primitives";
import { SettlementsWorkspace } from "@/components/settlements/settlements-workspace";
import { Skeleton } from "@/components/ui/skeleton";
import { settlementFilterSchema } from "@/lib/validations/settlements";
import { getTripSettlementsWorkspaceService } from "@/services/settlements.service";

export const metadata: Metadata = {
  title: "Trip Settlements",
};

export const instant = false;

async function SettlementsLoader({
  paramsPromise,
  searchParamsPromise,
}: {
  paramsPromise: Promise<{ tripId: string }>;
  searchParamsPromise: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ tripId }, raw] = await Promise.all([paramsPromise, searchParamsPromise]);

  const pick = (key: string): string | undefined => {
    const val = raw[key];
    return typeof val === "string" && val.trim().length > 0 ? val.trim() : undefined;
  };

  const parsedFilters = settlementFilterSchema.safeParse({
    status: pick("status"),
    fromUserId: pick("fromUserId"),
    toUserId: pick("toUserId"),
    fromDate: pick("fromDate"),
    toDate: pick("toDate"),
  });

  let data: Awaited<ReturnType<typeof getTripSettlementsWorkspaceService>> | null = null;
  let errorMessage: string | null = null;

  try {
    data = await getTripSettlementsWorkspaceService(
      tripId,
      parsedFilters.success ? parsedFilters.data : {}
    );
  } catch (err) {
    errorMessage = err instanceof Error ? err.message : "Unable to load settlements for this trip.";
  }

  if (errorMessage || !data) {
    return (
      <div
        role="alert"
        className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900"
      >
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
        <span>{errorMessage ?? "Unable to load settlements for this trip."}</span>
      </div>
    );
  }

  return <SettlementsWorkspace data={data} />;
}

export default function TripSettlementsPage({
  params,
  searchParams,
}: {
  params: Promise<{ tripId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <PageTransition>
      <Suspense fallback={<Skeleton className="h-[460px] w-full rounded-xl" />}>
        <SettlementsLoader paramsPromise={params} searchParamsPromise={searchParams} />
      </Suspense>
    </PageTransition>
  );
}
