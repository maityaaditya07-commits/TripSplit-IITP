export interface ActivityLogEntry {
  id: string;
  tripId: string;
  tripName?: string;
  actorId: string | null;
  actorName: string;
  action: string;
  entityType: string;
  entityId: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

/**
 * Formats trusted server-side activity_logs entries into safe, human-readable summaries.
 * Never exposes sensitive financial figures or internal IDs in general activity copy.
 */
export function formatActivitySummary(entry: ActivityLogEntry): {
  title: string;
  detail: string;
  tone: "orange" | "violet" | "emerald" | "slate";
} {
  const actor = entry.actorName || "A trip member";

  switch (entry.action) {
    case "trip.created":
      return {
        title: "Trip created",
        detail: `${actor} initialized the trip workspace.`,
        tone: "orange",
      };
    case "trip.updated":
      return {
        title: "Trip details updated",
        detail: `${actor} updated itinerary dates or trip settings.`,
        tone: "slate",
      };
    case "trip.activated":
      return {
        title: "Trip marked active",
        detail: `${actor} started the trip lifecycle.`,
        tone: "emerald",
      };
    case "trip.completed":
      return {
        title: "Trip completed",
        detail: `${actor} marked this trip as completed while preserving full history.`,
        tone: "violet",
      };
    case "trip.archived":
      return {
        title: "Trip archived",
        detail: `${actor} archived this trip in read-only history.`,
        tone: "slate",
      };
    case "trip.ownership_transferred":
      return {
        title: "Ownership transferred",
        detail: `${actor} transferred trip ownership to another active member.`,
        tone: "violet",
      };
    case "invite.created":
      return {
        title: "Invitation created",
        detail: `${actor} generated a secure trip invitation.`,
        tone: "violet",
      };
    case "invite.accepted":
      return {
        title: "Invitation accepted",
        detail: `${actor} accepted an invitation to join.`,
        tone: "emerald",
      };
    case "invite.revoked":
      return {
        title: "Invitation revoked",
        detail: `${actor} cancelled a pending invitation.`,
        tone: "slate",
      };
    case "member.joined":
      return {
        title: "Member joined",
        detail: `${actor} joined the trip and started a new membership period.`,
        tone: "emerald",
      };
    case "member.left":
      return {
        title: "Member left trip",
        detail: `${actor} left the trip; historical membership remains preserved.`,
        tone: "slate",
      };
    case "member.removed":
      return {
        title: "Member removed",
        detail: `${actor} closed a member's active trip participation.`,
        tone: "slate",
      };
    case "member.rejoined":
      return {
        title: "Member rejoined",
        detail: `${actor} reactivated a departed member with a new membership period.`,
        tone: "emerald",
      };
    case "member.role_updated": {
      const role = typeof entry.metadata.role === "string" ? entry.metadata.role : "member";
      return {
        title: "Member role updated",
        detail: `${actor} updated a member role to ${role}.`,
        tone: "violet",
      };
    }
    case "itinerary.stop_added": {
      const stopName =
        typeof entry.metadata.stop_name === "string" ? entry.metadata.stop_name : "a new stop";
      return {
        title: "Itinerary stop added",
        detail: `${actor} added ${stopName} to the route.`,
        tone: "orange",
      };
    }
    case "itinerary.stop_updated": {
      const stopName =
        typeof entry.metadata.stop_name === "string" ? entry.metadata.stop_name : "a stop";
      return {
        title: "Stop details updated",
        detail: `${actor} updated ${stopName}.`,
        tone: "slate",
      };
    }
    case "itinerary.stop_deleted": {
      const stopName =
        typeof entry.metadata.stop_name === "string" ? entry.metadata.stop_name : "a stop";
      return {
        title: "Itinerary stop removed",
        detail: `${actor} removed ${stopName} from the route.`,
        tone: "slate",
      };
    }
    case "itinerary.reordered":
      return {
        title: "Route reordered",
        detail: `${actor} updated the itinerary stop sequence.`,
        tone: "violet",
      };
    case "itinerary.leg_updated": {
      const mode =
        typeof entry.metadata.transport_mode === "string"
          ? entry.metadata.transport_mode
          : "travel";
      return {
        title: "Transport leg updated",
        detail: `${actor} set leg travel mode to ${mode}.`,
        tone: "emerald",
      };
    }
    case "expense.created": {
      const title = typeof entry.metadata.title === "string" ? entry.metadata.title : "an expense";
      const count =
        typeof entry.metadata.participant_count === "number"
          ? ` (${entry.metadata.participant_count} participants)`
          : "";
      return {
        title: "Expense recorded",
        detail: `${actor} added "${title}"${count}.`,
        tone: "orange",
      };
    }
    case "expense.updated": {
      const title = typeof entry.metadata.title === "string" ? entry.metadata.title : "an expense";
      return {
        title: "Expense updated",
        detail: `${actor} updated "${title}" and recalculated splits.`,
        tone: "violet",
      };
    }
    case "expense.voided": {
      const title = typeof entry.metadata.title === "string" ? entry.metadata.title : "an expense";
      return {
        title: "Expense voided",
        detail: `${actor} voided "${title}" while preserving audit history.`,
        tone: "slate",
      };
    }
    case "settlement.recorded":
      return {
        title: "Repayment recorded",
        detail: `${actor} reported a repayment awaiting receiver confirmation.`,
        tone: "orange",
      };
    case "settlement.confirmed":
      return {
        title: "Repayment confirmed",
        detail: `${actor} confirmed receipt of a recorded settlement.`,
        tone: "emerald",
      };
    case "settlement.disputed":
      return {
        title: "Repayment disputed",
        detail: `${actor} disputed a recorded settlement with an audit reason.`,
        tone: "violet",
      };
    case "settlement.cancelled":
      return {
        title: "Repayment cancelled",
        detail: `${actor} cancelled an unconfirmed settlement record.`,
        tone: "slate",
      };
    default:
      return {
        title: "Workspace update",
        detail: `${actor} performed ${entry.action}.`,
        tone: "slate",
      };
  }
}
