import { Activity } from "lucide-react";
import { formatActivitySummary, type ActivityLogEntry } from "@/services/activity.service";
import { cn } from "@/lib/utils";

function formatRelativeOrDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export function ActivityFeed({
  entries,
  showTripName = false,
}: {
  entries: ReadonlyArray<ActivityLogEntry>;
  showTripName?: boolean;
}) {
  if (entries.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/50 px-4 py-8 text-center">
        <Activity className="mb-2 h-5 w-5 text-slate-400" aria-hidden="true" />
        <p className="text-xs font-medium text-slate-700">No recorded activity yet</p>
        <p className="mt-1 text-[11px] text-slate-500">
          Trip updates, invitations, and membership changes appear here automatically.
        </p>
      </div>
    );
  }

  return (
    <ul className="space-y-3">
      {entries.map((entry) => {
        const formatted = formatActivitySummary(entry);
        const dotColor =
          formatted.tone === "orange"
            ? "bg-blue-600"
            : formatted.tone === "violet"
              ? "bg-zinc-900"
              : formatted.tone === "emerald"
                ? "bg-emerald-500"
                : "bg-slate-400";

        return (
          <li
            key={entry.id}
            className="flex items-start gap-3 rounded-lg border border-slate-100 bg-slate-50/60 px-3.5 py-2.5"
          >
            <span
              className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", dotColor)}
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                <p className="text-xs font-semibold text-slate-900">
                  {formatted.title}
                  {showTripName && entry.tripName ? (
                    <span className="ml-1.5 font-normal text-slate-500">· {entry.tripName}</span>
                  ) : null}
                </p>
                <time
                  dateTime={entry.createdAt}
                  className="text-[10px] text-slate-400 tabular-nums"
                >
                  {formatRelativeOrDate(entry.createdAt)}
                </time>
              </div>
              <p className="text-xs leading-relaxed text-slate-600">{formatted.detail}</p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
