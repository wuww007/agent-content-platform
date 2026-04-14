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
          <div className="mt-2 flex flex-wrap gap-2 text-xs">
            <span className="px-2 py-1 bg-gray-100 rounded">
              受众: {scheme.targetAudience}
            </span>
            <span className="px-2 py-1 bg-gray-100 rounded">
              时长: {scheme.estimatedDuration}
            </span>
          </div>
          {scheme.learningObjectives && scheme.learningObjectives.length > 0 && (
            <div className="mt-2">
              <span className="text-xs text-gray-500">学习目标:</span>
              <ul className="mt-1 text-xs text-gray-600 list-disc list-inside">
                {scheme.learningObjectives.slice(0, 3).map((obj, i) => (
                  <li key={i}>{obj}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
