import * as React from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

export interface ReviewNavProps extends React.HTMLAttributes<HTMLDivElement> {
  prevId?: string | null;
  nextId?: string | null;
  currentIndex: number;
  total: number;
  baseHref?: string;
}

export function ReviewNav({
  className,
  prevId,
  nextId,
  currentIndex,
  total,
  baseHref = "/admin/reviews",
  ...props
}: ReviewNavProps) {
  return (
    <div
      className={cn(
        "flex items-center justify-between py-3 px-4 bg-white border rounded-lg",
        className
      )}
      {...props}
    >
      {prevId ? (
        <Link href={`${baseHref}/${prevId}`}>
          <Button variant="outline" size="sm">
            ← 上一个
          </Button>
        </Link>
      ) : (
        <Button variant="outline" size="sm" disabled>
          ← 上一个
        </Button>
      )}

      <span className="text-sm text-gray-600">
        {currentIndex + 1} / {total}
      </span>

      {nextId ? (
        <Link href={`${baseHref}/${nextId}`}>
          <Button variant="outline" size="sm">
            下一个 →
          </Button>
        </Link>
      ) : (
        <Button variant="outline" size="sm" disabled>
          下一个 →
        </Button>
      )}
    </div>
  );
}
