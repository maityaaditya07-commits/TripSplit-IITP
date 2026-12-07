import type { Metadata } from "next";
import { Suspense } from "react";
import { AlertCircle } from "lucide-react";
import { AnalyticsWorkspace } from "@/components/analytics/analytics-workspace";
import { PageTransition } from "@/components/motion/primitives";
import { Skeleton } from "@/components/ui/skeleton";
import { analyticsFilterSchema } from "@/lib/validations/analytics";
import { getTripAnalyticsWorkspaceService } from "@/services/analytics.service";

export const metadata: Metadata = {
  title: "Trip Analytics",
  robots: {
    index: false,
    follow: false,
  },
};

export const instant = false;

async function AnalyticsLoader({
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

  const parsedFilters = analyticsFilterSchema.safeParse({
    fromDate: pick("fromDate"),
    toDate: pick("toDate"),
    granularity: pick("granularity"),
    includeVoided: pick("includeVoided") === "true",
  });

  let data: Awaited<ReturnType<typeof getTripAnalyticsWorkspaceService>> | null = null;
  let errorMessage: string | null = null;

  try {
    data = await getTripAnalyticsWorkspaceService(
      tripId,
      parsedFilters.success ? parsedFilters.data : {}
    );
  } catch (err) {
    errorMessage = err instanceof Error ? err.message : "Unable to load trip analytics.";
  }

  if (errorMessage || !data) {
    return (
      <div
        role="alert"
        className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900"
      >
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
        <span>{errorMessage ?? "Unable to load trip analytics."}</span>
      </div>
    );
  }

  return <AnalyticsWorkspace data={data} />;
}

export default function TripAnalyticsPage({
  params,
  searchParams,
}: {
  params: Promise<{ tripId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <PageTransition>
      <Suspense fallback={<Skeleton className="h-[460px] w-full rounded-xl" />}>
        <AnalyticsLoader paramsPromise={params} searchParamsPromise={searchParams} />
      </Suspense>
    </PageTransition>
  );
}
