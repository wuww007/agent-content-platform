import * as React from "react";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";

export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
  isOfficial: boolean;
  domainScore: number;
  sourceType?: string;
  matchedSource?: string;
}

export interface ResearchResultCardProps extends React.HTMLAttributes<HTMLDivElement> {
  result: SearchResult;
}

export function ResearchResultCard({
  result,
  ...props
}: ResearchResultCardProps) {
  return (
    <div
      className={cn(
        "p-4 rounded-lg border",
        result.isOfficial
          ? "bg-purple-50 border-purple-200"
          : "bg-white border-gray-200"
      )}
      {...props}
    >
      <div className="flex items-center gap-2 mb-1">
        {result.isOfficial && <Badge variant="purple">官方</Badge>}
        <span className="text-xs text-gray-400">
          {`可信度: ${result.domainScore}/100`}
        </span>
      </div>
      <h4 className="font-medium text-gray-900 text-sm">{result.title}</h4>
      <p className="text-sm text-gray-600 mt-1 line-clamp-2">
        {result.snippet}
      </p>
      <a
        href={result.url}
        target="_blank"
        rel="noopener noreferrer"
        className="text-xs text-blue-600 hover:underline mt-1 block truncate"
      >
        {result.url}
      </a>
    </div>
  );
}
