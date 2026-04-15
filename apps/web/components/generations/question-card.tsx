import * as React from "react";
import { cn } from "@/lib/utils";
import { RadioGroup, RadioItem } from "@/components/ui/radio-group";
import { CheckboxGroup, CheckboxItem } from "@/components/ui/checkbox-group";

export interface ClarificationQuestion {
  id: string;
  text: string;
  type: "single_choice" | "multiple_choice" | "text";
  options?: { value: string; label: string }[];
}

export interface QuestionCardProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "value" | "onChange"> {
  question: ClarificationQuestion;
  value?: string;
  onChange?: (value: string) => void;
}

export function QuestionCard({
  className,
  question,
  value,
  onChange,
  ...props
}: QuestionCardProps) {
  return (
    <div className={cn("space-y-2", className)} {...props}>
      <label className="block text-sm font-medium text-gray-700">
        {question.text}
      </label>
      {question.type === "text" ? (
        <input
          data-testid={`question-input-${question.id}`}
          type="text"
          id={question.id}
          name={question.id}
          value={value || ""}
          onChange={(e) => onChange?.(e.target.value)}
          className="w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 text-sm"
          placeholder="请输入您的回答"
        />
      ) : question.type === "single_choice" ? (
        <RadioGroup
          data-testid={`question-input-${question.id}`}
          name={question.id}
          value={value || ""}
          onValueChange={(v) => onChange?.(v)}
        >
          {question.options?.map((option) => (
            <RadioItem
              key={option.value}
              value={option.value}
              label={option.label}
            />
          ))}
        </RadioGroup>
      ) : question.type === "multiple_choice" ? (
        <CheckboxGroup
          data-testid={`question-input-${question.id}`}
          values={value ? JSON.parse(value) : []}
          onValuesChange={(vals) => onChange?.(JSON.stringify(vals))}
        >
          {question.options?.map((option) => (
            <CheckboxItem
              key={option.value}
              value={option.value}
              label={option.label}
            />
          ))}
        </CheckboxGroup>
      ) : null}
    </div>
  );
}
