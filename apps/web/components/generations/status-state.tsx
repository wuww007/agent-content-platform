import * as React from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

export interface StatusStateProps extends React.HTMLAttributes<HTMLDivElement> {
  icon: React.ReactNode;
  title: string;
  description?: string;
  actions?: {
    label: string;
    variant?: "primary" | "secondary" | "danger";
    onClick?: () => void;
    href?: string;
    disabled?: boolean;
    "data-testid"?: string;
  }[];
}

const linkVariantStyles = {
  primary:
    "bg-blue-600 text-white hover:bg-blue-700 focus:ring-blue-600",
  secondary:
    "bg-gray-100 text-gray-700 hover:bg-gray-200 focus:ring-gray-400",
  danger:
    "bg-red-600 text-white hover:bg-red-700 focus:ring-red-600",
};

export function StatusState({
  className,
  icon,
  title,
  description,
  actions,
  ...props
}: StatusStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center py-12 text-center",
        className
      )}
      {...props}
    >
      <div className="w-16 h-16 mb-4 flex items-center justify-center rounded-full bg-gray-100 text-gray-600">
        {icon}
      </div>
      <h3 className="text-lg font-semibold text-gray-900 mb-1">{title}</h3>
      {description && (
        <p className="text-sm text-gray-500 max-w-md mb-6">{description}</p>
      )}
      {actions && actions.length > 0 && (
        <div className="flex flex-col gap-3 w-full max-w-xs">
          {actions.map((action, i) =>
            action.href ? (
              <Link
                key={i}
                href={action.href}
                data-testid={action["data-testid"]}
                className={cn(
                  "inline-flex items-center justify-center rounded-lg font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-offset-2 px-4 py-2 text-sm",
                  linkVariantStyles[action.variant || "primary"]
                )}
              >
                {action.label}
              </Link>
            ) : (
              <Button
                key={i}
                variant={action.variant || "primary"}
                onClick={action.onClick}
                disabled={action.disabled}
                data-testid={action["data-testid"]}
              >
                {action.label}
              </Button>
            )
          )}
        </div>
      )}
    </div>
  );
}
