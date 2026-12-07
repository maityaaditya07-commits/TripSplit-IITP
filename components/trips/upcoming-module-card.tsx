import Link from "next/link";
import { ArrowLeft, Clock } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { StageNotice } from "@/components/shared/stage-notice";
import { Button } from "@/components/ui/button";

export function UpcomingModuleCard({
  tripId,
  moduleName,
  stageLabel,
  description,
}: {
  tripId: string;
  moduleName: string;
  stageLabel: string;
  description: string;
}) {
  return (
    <div className="space-y-5">
      <StageNotice
        tone="violet"
        title={`${moduleName} — Scheduled for ${stageLabel}`}
        description="Trip workspace navigation is active across all sections. No simulated financial or route data is shown here until this module's backend engine is wired."
      />
      <EmptyState
        icon={<Clock className="h-6 w-6" aria-hidden="true" />}
        title={`${moduleName} unlocks in ${stageLabel}`}
        description={description}
        action={
          <Link href={`/trips/${tripId}/overview`}>
            <Button variant="outline" className="gap-1.5">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Back to Trip Overview</span>
            </Button>
          </Link>
        }
        secondaryAction={
          <Link href={`/trips/${tripId}/members`}>
            <Button>Manage Members & Invites</Button>
          </Link>
        }
      />
    </div>
  );
}
