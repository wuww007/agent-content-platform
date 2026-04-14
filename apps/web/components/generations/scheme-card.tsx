import * as React from "react";
import { cn } from "@/lib/utils";

export interface TutorialScheme {
  id: string;
  title: string;
  description: string;
  targetAudience: string;
  learningObjectives: string[];
  estimatedDuration: string;
  prerequisites: string[];
  searchKeywords: string[];
}

export interface SchemeCardProps extends React.HTMLAttributes<HTMLDivElement> {
  scheme: TutorialScheme;
  selected?: boolean;
  onSelect?: () => void;
}

export function SchemeCard({
  scheme,
  selected,
  onSelect,
  ...props
}: SchemeCardProps) {
  return (
    <div
      onClick={onSelect}
      className={cn(
        "p-4 rounded-lg cursor-pointer transition-all border",
        selected
          ? "bg-blue-50 border-blue-200"
          : "bg-white border-gray-200 hover:border-blue-300"
      )}
      {...props}
    >
      <div className="flex items-start gap-3">
        <input
          type="radio"
          name="scheme"
          value={scheme.id}
          checked={selected}
          onChange={onSelect}
          className="mt-1 w-4 h-4 text-blue-600 focus:ring-blue-500"
        />
        <div className="flex-1 min-w-0">
          <h4 className="font-medium text-gray-900">{scheme.title}</h4>
          <p className="text-sm text-gray-600 mt-1">{scheme.description}</p>
          <div className="mt-2 text-xs text-gray-600">
            {`受众: ${scheme.targetAudience} | 时长: ${scheme.estimatedDuration}`}
          </div>
        </div>
      </div>
    </div>
  );
}
