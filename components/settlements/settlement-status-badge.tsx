import { AlertOctagon, Ban, CheckCircle2, Clock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { SettlementStatus } from "@/types";

export function SettlementStatusBadge({ status }: { status: SettlementStatus }) {
  switch (status) {
    case "recorded":
      return (
        <Badge variant="outline" className="gap-1 border-amber-300 bg-amber-50 text-amber-800">
          <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span>Reported · Pending</span>
        </Badge>
      );
    case "confirmed":
      return (
        <Badge variant="success" className="gap-1">
          <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span>Confirmed Receipt</span>
        </Badge>
      );
    case "disputed":
      return (
        <Badge variant="outline" className="gap-1 border-red-300 bg-red-50 text-red-800">
          <AlertOctagon className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span>Disputed</span>
        </Badge>
      );
    case "cancelled":
      return (
        <Badge variant="secondary" className="gap-1">
          <Ban className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span>Cancelled</span>
        </Badge>
      );
  }
}
