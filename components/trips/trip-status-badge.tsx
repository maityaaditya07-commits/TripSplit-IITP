import { Archive, CalendarClock, CheckCircle2, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { TripStatus } from "@/types";

export function TripStatusBadge({ status }: { status: TripStatus }) {
  switch (status) {
    case "active":
      return (
        <Badge variant="success" className="gap-1">
          <Sparkles className="h-3 w-3" aria-hidden="true" />
          <span>Active</span>
        </Badge>
      );
    case "completed":
      return (
        <Badge variant="violet" className="gap-1">
          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
          <span>Completed</span>
        </Badge>
      );
    case "archived":
      return (
        <Badge variant="secondary" className="gap-1">
          <Archive className="h-3 w-3" aria-hidden="true" />
          <span>Archived</span>
        </Badge>
      );
    default:
      return (
        <Badge variant="default" className="gap-1">
          <CalendarClock className="h-3 w-3" aria-hidden="true" />
          <span>Upcoming</span>
        </Badge>
      );
  }
}
