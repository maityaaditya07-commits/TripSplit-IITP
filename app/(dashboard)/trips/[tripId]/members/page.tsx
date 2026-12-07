import type { Metadata } from "next";
import { Suspense } from "react";
import { MembersManager } from "@/components/members/members-manager";
import { PageTransition } from "@/components/motion/primitives";
import { Skeleton } from "@/components/ui/skeleton";
import { getTripMembersWorkspaceService } from "@/services/members.service";

export const metadata: Metadata = {
  title: "Trip Members & Invitations",
};

export const instant = false;

async function MembersLoader({ paramsPromise }: { paramsPromise: Promise<{ tripId: string }> }) {
  const { tripId } = await paramsPromise;
  const data = await getTripMembersWorkspaceService(tripId);
  return <MembersManager data={data} />;
}

export default function TripMembersPage({ params }: { params: Promise<{ tripId: string }> }) {
  return (
    <PageTransition>
      <Suspense fallback={<Skeleton className="h-96 w-full rounded-xl" />}>
        <MembersLoader paramsPromise={params} />
      </Suspense>
    </PageTransition>
  );
}
