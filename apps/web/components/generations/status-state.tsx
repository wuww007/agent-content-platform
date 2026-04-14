import * as React from "react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

export interface StatusStateProps extends React.HTMLAttributes<HTMLDivElement> {
  icon: React.ReactNode;
  title: string;
  description?: string;
  actions?: {
    label: string;
    variant?: "primary" | "secondary" | "danger";
    onClick: () => void;
    disabled?: boolean;
  }[];
}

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
          {actions.map((action, i) => (
            <Button
              key={i}
              variant={action.variant || "primary"}
              onClick={action.onClick}
              disabled={action.disabled}
            >
              {action.label}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
