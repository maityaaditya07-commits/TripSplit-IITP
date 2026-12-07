import { Suspense } from "react";
import { redirect } from "next/navigation";
import { WorkspaceSkeleton } from "@/components/shared/workspace-skeleton";

export const instant = false;

async function TripRedirectLoader({
  paramsPromise,
}: {
  paramsPromise: Promise<{ tripId: string }>;
}) {
  const { tripId } = await paramsPromise;
  return redirect(`/trips/${tripId}/overview`);
}

export default function TripRootRedirectPage({ params }: { params: Promise<{ tripId: string }> }) {
  return (
    <Suspense fallback={<WorkspaceSkeleton />}>
      <TripRedirectLoader paramsPromise={params} />
    </Suspense>
  );
}
