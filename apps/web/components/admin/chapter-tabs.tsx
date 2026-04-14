import * as React from "react";
import { cn } from "@/lib/utils";

export interface ChapterTab {
  id: string;
  order: number;
  title: string;
}

export interface ChapterTabsProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "onSelect"> {
  chapters: ChapterTab[];
  activeId?: string;
  onSelect?: (id: string) => void;
}

export function ChapterTabs({
  className,
  chapters,
  activeId,
  onSelect,
  ...props
}: ChapterTabsProps) {
  const sorted = React.useMemo(
    () => [...chapters].sort((a, b) => a.order - b.order),
    [chapters]
  );

  return (
    <div
      className={cn(
        "flex flex-wrap gap-2 p-3 bg-gray-50 rounded-lg border",
        className
      )}
      {...props}
    >
      {sorted.map((chapter) => {
        const isActive = chapter.id === activeId;
        return (
          <button
            key={chapter.id}
            onClick={() => onSelect?.(chapter.id)}
            className={cn(
              "px-3 py-1.5 text-sm rounded-lg border transition-colors",
              isActive
                ? "bg-blue-600 text-white border-blue-600"
                : "bg-white text-gray-700 border-gray-200 hover:border-blue-300"
            )}
          >
            {`第${chapter.order}章 ${chapter.title}`}
          </button>
        );
      })}
    </div>
  );
}
