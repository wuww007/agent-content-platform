import * as React from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { Badge, BadgeProps } from "./badge";

export interface PageHeaderProps extends React.HTMLAttributes<HTMLDivElement> {
  backHref?: string;
  backLabel?: string;
  title: string;
  badge?: {
    label: string;
    variant: NonNullable<BadgeProps["variant"]>;
  };
}

const PageHeader = React.forwardRef<HTMLDivElement, PageHeaderProps>(
  ({ className, backHref, backLabel = "返回", title, badge, ...props }, ref) => {
    return (
      <div
        ref={ref}
        className={cn(
          "flex items-center justify-between py-4",
          className
        )}
        {...props}
      >
        <div className="flex items-center gap-3">
          {backHref && (
            <Link
              href={backHref}
              className="inline-flex items-center text-sm text-gray-600 hover:text-gray-800 transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 rounded"
            >
              {`← ${backLabel}`}
            </Link>
          )}
        </div>

        <h1 className="text-xl font-semibold text-gray-900 truncate px-4 text-center flex-1 min-w-0">{title}</h1>

        <div className="flex items-center justify-end min-w-[4rem]">
          {badge && <Badge variant={badge.variant}>{badge.label}</Badge>}
        </div>
      </div>
    );
  }
);
PageHeader.displayName = "PageHeader";

export { PageHeader };
