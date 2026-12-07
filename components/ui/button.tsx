import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl text-sm font-medium transition-all duration-200 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 cursor-pointer active:scale-[0.985]",
  {
    variants: {
      variant: {
        default:
          "bg-[var(--brand-blue)] text-white shadow-[0_6px_18px_-6px_rgba(0,122,255,0.55)] hover:bg-[var(--brand-blue-strong)]",
        secondary:
          "bg-white/75 backdrop-blur-md text-zinc-950 hover:bg-white border border-slate-200/80 shadow-xs",
        outline:
          "border border-slate-200/90 bg-white/80 backdrop-blur-md text-zinc-950 shadow-xs hover:bg-white hover:border-slate-300",
        ghost: "text-slate-700 hover:bg-slate-900/5 hover:text-zinc-950",
        violet:
          "bg-zinc-950 text-white shadow-[0_6px_18px_-6px_rgba(9,9,11,0.45)] hover:bg-zinc-800",
        destructive: "bg-red-600 text-white shadow-xs hover:bg-red-700",
        link: "text-[var(--brand-blue)] underline-offset-4 hover:underline",
      },
      size: {
        default: "h-10 px-4 py-2",
        sm: "h-9 rounded-lg px-3 text-xs",
        lg: "h-11 rounded-xl px-6 text-base",
        icon: "h-10 w-10",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, type = "button", ...props }, ref) => {
    return (
      <button
        ref={ref}
        type={type}
        className={cn(buttonVariants({ variant, size, className }))}
        {...props}
      />
    );
  }
);
Button.displayName = "Button";

export { Button, buttonVariants };
