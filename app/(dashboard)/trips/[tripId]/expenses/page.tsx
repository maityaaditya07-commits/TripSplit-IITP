import type { Metadata } from "next";
import { Suspense } from "react";
import { AlertCircle } from "lucide-react";
import { ExpensesWorkspace } from "@/components/expenses/expenses-workspace";
import { PageTransition } from "@/components/motion/primitives";
import { Skeleton } from "@/components/ui/skeleton";
import { getTripExpensesWorkspaceService } from "@/services/expenses.service";

export const metadata: Metadata = {
  title: "Trip Expenses",
};

export const instant = false;

async function ExpensesLoader({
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

  let data: Awaited<ReturnType<typeof getTripExpensesWorkspaceService>> | null = null;
  let errorMessage: string | null = null;

  try {
    data = await getTripExpensesWorkspaceService(tripId, {
      search: pick("search"),
      category: pick("category") as Parameters<
        typeof getTripExpensesWorkspaceService
      >[1] extends infer F
        ? F extends { category?: infer C }
          ? C
          : never
        : never,
      paidBy: pick("paidBy"),
      participantId: pick("participantId"),
      fromDate: pick("fromDate"),
      toDate: pick("toDate"),
      includeVoided: pick("includeVoided") === "true",
      page: pick("page") ? Number(pick("page")) : 1,
    });
  } catch (err) {
    errorMessage = err instanceof Error ? err.message : "Unable to load expenses for this trip.";
  }

  if (errorMessage || !data) {
    return (
      <div
        role="alert"
        className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900"
      >
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
        <span>{errorMessage ?? "Unable to load expenses for this trip."}</span>
      </div>
    );
  }

  return <ExpensesWorkspace data={data} />;
}

export default function TripExpensesPage({
  params,
  searchParams,
}: {
  params: Promise<{ tripId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <PageTransition>
      <Suspense fallback={<Skeleton className="h-[460px] w-full rounded-xl" />}>
        <ExpensesLoader paramsPromise={params} searchParamsPromise={searchParams} />
      </Suspense>
    </PageTransition>
  );
}
