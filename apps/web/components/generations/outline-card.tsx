import * as React from "react";
import { cn } from "@/lib/utils";

export interface ChapterOutline {
  order: number;
  title: string;
  description: string;
  estimatedReadTime: number;
  keyPoints?: string[];
}

export interface OutlineCardProps extends React.HTMLAttributes<HTMLDivElement> {
  outline: ChapterOutline;
}

export function OutlineCard({
  className,
  outline,
  ...props
}: OutlineCardProps) {
  return (
    <div
      className={cn(
        "bg-white border border-gray-200 rounded-lg p-4",
        className
      )}
      {...props}
    >
      <div className="flex items-center gap-2 mb-2 text-sm text-gray-500">
        <span className="font-medium">第 {outline.order} 章</span>
        <span>|</span>
        <span>预计 {outline.estimatedReadTime} 分钟</span>
      </div>
      <h4 className="font-medium text-gray-900 text-lg">{outline.title}</h4>
      <p className="text-sm text-gray-600 mt-1">{outline.description}</p>
      {outline.keyPoints && outline.keyPoints.length > 0 && (
        <div className="mt-3">
          <span className="text-sm text-gray-500">要点：</span>
          <div className="flex flex-wrap gap-2 mt-1">
            {outline.keyPoints.map((point, i) => (
              <span
                key={i}
                className="px-2 py-1 bg-gray-100 text-gray-700 text-sm rounded border"
              >
                {point}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
