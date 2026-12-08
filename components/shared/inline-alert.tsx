import { AlertCircle, CheckCircle2 } from "lucide-react";
import { cn } from "@/lib/utils";

type InlineAlertTone = "error" | "warning" | "success";

const TONE_STYLES: Record<InlineAlertTone, string> = {
  error: "border-red-200 bg-red-50 text-red-900",
  warning: "border-amber-200 bg-amber-50 text-amber-900",
  success: "border-emerald-200 bg-emerald-50 text-emerald-900",
};

const ICON_STYLES: Record<InlineAlertTone, string> = {
  error: "text-red-600",
  warning: "text-amber-600",
  success: "text-emerald-600",
};

export function InlineAlert({
  message,
  tone = "error",
  className,
}: {
  message: string;
  tone?: InlineAlertTone;
  className?: string;
}) {
  const Icon = tone === "success" ? CheckCircle2 : AlertCircle;

  return (
    <div
      role="alert"
      className={cn(
        "flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs",
        TONE_STYLES[tone],
        className
      )}
    >
      <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", ICON_STYLES[tone])} aria-hidden="true" />
      <span className="min-w-0 leading-relaxed">{message}</span>
    </div>
  );
}
