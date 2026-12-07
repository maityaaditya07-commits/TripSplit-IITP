import * as React from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";

export function BrandLogo({
  variant = "light",
  href = "/",
  className,
}: {
  variant?: "light" | "dark";
  href?: string;
  className?: string;
}) {
  const textColor = variant === "dark" ? "text-white" : "text-zinc-950";
  const subColor = variant === "dark" ? "text-slate-400" : "text-slate-500";

  return (
    <Link
      href={href}
      className={cn(
        "inline-flex items-center gap-2.5 rounded-xl transition-opacity hover:opacity-90 focus-visible:outline-none",
        className
      )}
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 40 40"
        fill="none"
        className="h-8 w-8 shrink-0 drop-shadow-[0_4px_10px_rgba(0,122,255,0.2)]"
        aria-hidden="true"
      >
        <rect
          width="40"
          height="40"
          rx="11"
          fill={variant === "dark" ? "#141418" : "#09090B"}
          stroke="rgba(255,255,255,0.14)"
          strokeWidth="1"
        />
        <path
          d="M10 26C13.5 26 14.5 14 20 14C25.5 14 26.5 26 30 26"
          stroke="#007AFF"
          strokeWidth="2.75"
          strokeLinecap="round"
        />
        <circle cx="10" cy="26" r="3" fill="#007AFF" />
        <circle cx="20" cy="14" r="3" fill="#FFFFFF" />
        <circle cx="30" cy="26" r="3" fill="#60A5FA" />
      </svg>
      <div className="flex flex-col leading-none">
        <span className={cn("text-base font-bold tracking-tight", textColor)}>TripSplit</span>
        <span className={cn("text-[10px] font-medium tracking-wider uppercase", subColor)}>
          Travel Ledger
        </span>
      </div>
    </Link>
  );
}
