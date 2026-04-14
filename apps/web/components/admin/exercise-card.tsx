import * as React from "react";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";

export interface Exercise {
  id: string;
  question: string;
  type: "single_choice" | "multiple_choice" | "fill_blank" | "code";
  options?: string[];
  answer: string;
  explanation?: string;
  difficulty: "easy" | "medium" | "hard";
  relatedChapterOrder?: number;
  relatedChapterTitle?: string;
}

export interface ExerciseCardProps extends React.HTMLAttributes<HTMLDivElement> {
  exercise: Exercise;
  index?: number;
}

const difficultyMap: Record<string, { label: string; variant: "green" | "yellow" | "red" }> = {
  easy: { label: "简单", variant: "green" },
  medium: { label: "中等", variant: "yellow" },
  hard: { label: "困难", variant: "red" },
};

const typeMap: Record<string, string> = {
  single_choice: "单选题",
  multiple_choice: "多选题",
  fill_blank: "填空题",
  code: "编程题",
};

export function ExerciseCard({
  className,
  exercise,
  index,
  ...props
}: ExerciseCardProps) {
  const difficulty = difficultyMap[exercise.difficulty] || {
    label: exercise.difficulty,
    variant: "gray" as const,
  };

  return (
    <div
      className={cn(
        "bg-white border border-gray-200 rounded-lg p-4 space-y-3",
        className
      )}
      {...props}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1">
          <div className="flex items-center gap-2 mb-2">
            {index !== undefined && (
              <span className="text-sm text-gray-400">#{index + 1}</span>
            )}
            <Badge variant={difficulty.variant}>{difficulty.label}</Badge>
            <Badge variant="gray">{typeMap[exercise.type] || exercise.type}</Badge>
          </div>
          <h4 className="font-medium text-gray-900">{exercise.question}</h4>
        </div>
      </div>

      {exercise.options && exercise.options.length > 0 && (
        <div className="space-y-1 pl-2">
          {exercise.options.map((opt, i) => (
            <div key={i} className="text-sm text-gray-700">
              {String.fromCharCode(65 + i)}. {opt}
            </div>
          ))}
        </div>
      )}

      <div className="pt-2 border-t border-gray-100">
        <p className="text-sm">
          <span className="text-gray-500">答案：</span>
          <span className="font-medium text-gray-900">{exercise.answer}</span>
        </p>
        {exercise.explanation && (
          <p className="text-sm mt-1">
            <span className="text-gray-500">解析：</span>
            <span className="text-gray-700">{exercise.explanation}</span>
          </p>
        )}
        {exercise.relatedChapterTitle && (
          <p className="text-sm mt-1 text-gray-500">
            关联章节：第{exercise.relatedChapterOrder}章 {exercise.relatedChapterTitle}
          </p>
        )}
      </div>
    </div>
  );
}
