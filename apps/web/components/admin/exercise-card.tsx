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
  return (
    <div
      className={cn(
        "bg-gray-50 border border-gray-200 rounded-lg p-4 space-y-2",
        className
      )}
      {...props}
    >
      <h4 className="font-medium text-gray-900">
        {index !== undefined ? `${index + 1}. ${exercise.question}` : exercise.question}
      </h4>

      {exercise.options && exercise.options.length > 0 && (
        <p className="text-sm text-gray-700">
          {exercise.options
            .map((opt, i) => `${String.fromCharCode(65 + i)}. ${opt}`)
            .join("  ")}
        </p>
      )}
    </div>
  );
}
