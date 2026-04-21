import * as React from "react";
import { cn } from "@/lib/utils";

export interface Exercise {
  id: string;
  question: string;
  type: "single_choice" | "multiple_choice" | "fill_blank" | "code" | "short_answer";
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

export function ExerciseCard({
  className,
  exercise,
  index,
  ...props
}: ExerciseCardProps) {
  const isQuiz = exercise.type === "single_choice" || exercise.type === "multiple_choice";
  const isShortAnswer = exercise.type === "short_answer";
  const isCoding = exercise.type === "code";

  return (
    <div
      className={cn(
        "bg-gray-50 border border-gray-200 rounded-lg p-4 space-y-3",
        className
      )}
      {...props}
    >
      <div className="flex items-start justify-between gap-2">
        <h4 className="font-medium text-gray-900">
          {index !== undefined ? `${index + 1}. ` : ""}
          {exercise.question.split('\n')[0]}
        </h4>
        <span className={cn(
          "text-xs px-2 py-0.5 rounded-full shrink-0",
          exercise.difficulty === "easy" && "bg-green-100 text-green-700",
          exercise.difficulty === "medium" && "bg-yellow-100 text-yellow-700",
          exercise.difficulty === "hard" && "bg-red-100 text-red-700",
        )}>
          {exercise.difficulty === "easy" ? "简单" : exercise.difficulty === "medium" ? "中等" : "困难"}
        </span>
      </div>

      {/* 选择题选项 */}
      {isQuiz && exercise.options && exercise.options.length > 0 && (
        <div className="space-y-1">
          {exercise.options.map((opt, i) => (
            <p key={i} className="text-sm text-gray-700">
              {opt}
            </p>
          ))}
        </div>
      )}

      {/* 答案 */}
      <div className="space-y-1">
        <p className="text-sm font-medium text-gray-800">
          答案: {exercise.answer}
        </p>
      </div>

      {/* 解析/提示 */}
      {exercise.explanation && (
        <div className="text-sm text-gray-600 bg-white rounded p-2 border border-gray-100">
          <p className="font-medium text-gray-700 mb-1">解析:</p>
          <p className="whitespace-pre-wrap">{exercise.explanation}</p>
        </div>
      )}

      {/* 章节关联 */}
      {exercise.relatedChapterTitle && (
        <p className="text-xs text-gray-400">
          关联章节: 第{exercise.relatedChapterOrder}章 {exercise.relatedChapterTitle}
        </p>
      )}
    </div>
  );
}
