import * as React from "react";
import { cn } from "@/lib/utils";

export interface AvatarProps extends React.HTMLAttributes<HTMLDivElement> {
  initials: string;
  size?: "sm" | "md" | "lg";
}

export function Avatar({ initials, size = "md", className, ...props }: AvatarProps) {
  const sizeClass =
    size === "sm" ? "h-8 w-8 text-xs" : size === "lg" ? "h-11 w-11 text-sm" : "h-9 w-9 text-xs";

  return (
    <div
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full bg-blue-500/12 font-semibold text-blue-700 ring-1 ring-blue-500/25 select-none",
        sizeClass,
        className
      )}
      {...props}
    >
      {initials.slice(0, 2).toUpperCase()}
    </div>
  );
}
