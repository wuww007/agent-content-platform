import * as React from "react";
import { cn } from "@/lib/utils";

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?:
    | "blue"
    | "green"
    | "yellow"
    | "red"
    | "purple"
    | "pink"
    | "amber"
    | "indigo"
    | "gray"
    | "slate";
}

const Badge = React.forwardRef<HTMLSpanElement, BadgeProps>(
  ({ className, variant = "gray", ...props }, ref) => {
    const variants: Record<string, string> = {
      blue: "bg-blue-100 text-blue-700",
      green: "bg-green-100 text-green-700",
      yellow: "bg-yellow-100 text-yellow-700",
      red: "bg-red-100 text-red-700",
      purple: "bg-purple-100 text-purple-700",
      pink: "bg-pink-100 text-pink-700",
      amber: "bg-amber-100 text-amber-700",
      indigo: "bg-indigo-100 text-indigo-700",
      gray: "bg-gray-100 text-gray-700",
      slate: "bg-slate-100 text-slate-700",
    };

    return (
      <span
        ref={ref}
        className={cn(
          "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium",
          variants[variant],
          className
        )}
        {...props}
      />
    );
  }
);
Badge.displayName = "Badge";

export { Badge };
