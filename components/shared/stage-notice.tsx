import * as React from "react";
import { Info } from "lucide-react";
import { cn } from "@/lib/utils";

export function StageNotice({
  title,
  description,
  tone = "slate",
  className,
}: {
  title: string;
  description: string;
  tone?: "slate" | "blue" | "violet" | "orange";
  className?: string;
}) {
  const styles =
    tone === "violet"
      ? "border-slate-200/90 bg-zinc-950/[0.03] text-zinc-950"
      : tone === "blue" || tone === "orange"
        ? "border-blue-200/80 bg-blue-50/75 text-blue-950 backdrop-blur-md"
        : "border-slate-200/80 bg-white/75 text-zinc-950 backdrop-blur-md";

  const iconColor =
    tone === "violet"
      ? "text-zinc-900"
      : tone === "blue" || tone === "orange"
        ? "text-blue-600"
        : "text-slate-600";

  return (
    <div
      role="status"
      className={cn(
        "flex items-start gap-3 rounded-xl border px-4 py-3 text-sm",
        styles,
        className
      )}
    >
      <Info className={cn("mt-0.5 h-4 w-4 shrink-0", iconColor)} aria-hidden="true" />
      <div className="min-w-0 flex-1 space-y-0.5 [overflow-wrap:anywhere]">
        <p className="font-medium">{title}</p>
        <p className="text-xs leading-relaxed opacity-85 sm:text-sm">{description}</p>
      </div>
    </div>
  );
}
