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
              className="inline-flex items-center text-sm text-gray-500 hover:text-gray-700 transition-colors"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="mr-1"
                aria-hidden="true"
              >
                <path d="m15 18-6-6 6-6" />
              </svg>
              {backLabel}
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
