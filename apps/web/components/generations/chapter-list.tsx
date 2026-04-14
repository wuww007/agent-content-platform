import * as React from "react";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";

export interface Chapter {
  id: string;
  order: number;
  title: string;
  aiGenerationStatus: string;
  revisionCount: number;
}

export interface ChapterListProps extends React.HTMLAttributes<HTMLDivElement> {
  chapters: Chapter[];
  activeChapterId?: string;
  onChapterClick?: (chapter: Chapter) => void;
}

const chapterStatusMap: Record<string, { label: string }> = {
  MANUAL: { label: "手动" },
  OUTLINE: { label: "大纲阶段" },
  GENERATING: { label: "生成中" },
  VALIDATING: { label: "验证中" },
  READY: { label: "就绪" },
  NEEDS_REVISION: { label: "需修改" },
};

const chapterStatusToBadgeVariant: Record<
  string,
  "blue" | "green" | "yellow" | "red" | "purple" | "pink" | "amber" | "indigo" | "gray" | "slate"
> = {
  MANUAL: "gray",
  OUTLINE: "slate",
  GENERATING: "blue",
  VALIDATING: "amber",
  READY: "green",
  NEEDS_REVISION: "red",
};

export function ChapterList({
  className,
  chapters,
  activeChapterId,
  onChapterClick,
  ...props
}: ChapterListProps) {
  const sorted = React.useMemo(
    () => [...chapters].sort((a, b) => a.order - b.order),
    [chapters]
  );

  return (
    <div className={cn("space-y-2", className)} {...props}>
      {sorted.map((chapter) => {
        const isActive = chapter.id === activeChapterId;
        const status = chapterStatusMap[chapter.aiGenerationStatus] || {
          label: chapter.aiGenerationStatus,
        };
        return (
          <div
            key={chapter.id}
            onClick={() => onChapterClick?.(chapter)}
            className={cn(
              "rounded-lg p-3 flex items-center justify-between cursor-pointer transition-colors",
              isActive
                ? "bg-blue-50 border border-blue-200"
                : "bg-gray-50 hover:bg-gray-100"
            )}
          >
            <div className="font-medium text-sm">
              {chapter.order}. {chapter.title}
            </div>
            <Badge
              variant={
                chapterStatusToBadgeVariant[chapter.aiGenerationStatus] || "gray"
              }
            >
              {status.label}
            </Badge>
          </div>
        );
      })}
    </div>
  );
}
