"use client";

import { useState } from "react";
import { Card, CardHeader, CardTitle, CardContent, CardFooter } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

interface Section {
  id: string;
  order: number;
  title: string;
  keyPoints: string[];
  status: string;
  targetLength: number | null;
  content?: string | null;
}

interface ChapterReviewPanelProps {
  chapterIndex: number;
  chapterTitle: string;
  chapterContent?: string;
  sections: Section[];
  totalChapters: number;
  onApprove: (comment: string) => void;
  onRegenerateChapter: (feedback: string) => void;
  onRegenerateSection: (sectionId: string, feedback: string) => void;
  isProcessing?: boolean;
  reviewAction?: string | null;
}

const sectionStatusLabels: Record<string, { label: string; variant: "green" | "yellow" | "blue" | "gray" }> = {
  PENDING: { label: "待生成", variant: "gray" },
  OUTLINED: { label: "已生成大纲", variant: "blue" },
  EXPANDING: { label: "生成中", variant: "yellow" },
  COMPLETED: { label: "已完成", variant: "green" },
};

function SectionAccordion({
  section,
  onRegenerate,
  isRegenerating,
}: {
  section: Section;
  onRegenerate: (feedback: string) => void;
  isRegenerating: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const [showFeedback, setShowFeedback] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const status = sectionStatusLabels[section.status] || { label: section.status, variant: "gray" as const };
  const isCompleted = section.status === "COMPLETED";

  const handleSubmit = async () => {
    setSubmitting(true);
    try {
      await onRegenerate(feedback);
      setShowFeedback(false);
      setFeedback("");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="border border-gray-200 rounded-lg overflow-hidden bg-white">
      {/* Section header */}
      <button
        type="button"
        className="w-full px-4 py-3 flex items-center gap-3 hover:bg-gray-50 transition-colors text-left"
        onClick={() => setExpanded(!expanded)}
      >
        {/* Status indicator */}
        <div className="flex items-center gap-1.5 shrink-0">
          <div
            className={cn(
              "w-2 h-2 rounded-full",
              status.variant === "green" && "bg-green-500",
              status.variant === "yellow" && "bg-yellow-500 animate-pulse",
              status.variant === "blue" && "bg-blue-500",
              status.variant === "gray" && "bg-gray-400"
            )}
          />
          <span className="text-xs text-gray-500">{section.order + 1}</span>
        </div>

        {/* Title */}
        <span className="flex-1 font-medium text-gray-900 text-sm">{section.title}</span>

        {/* Status badge */}
        <Badge variant={status.variant} className="shrink-0 text-xs">
          {status.label}
        </Badge>

        {/* Expand icon */}
        <svg
          className={cn(
            "w-4 h-4 text-gray-400 shrink-0 transition-transform",
            expanded && "rotate-180"
          )}
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {/* Expanded content */}
      {expanded && (
        <div className="border-t border-gray-100 px-4 py-4 space-y-4">
          {/* Key points */}
          {section.keyPoints && section.keyPoints.length > 0 && (
            <div>
              <h5 className="text-xs font-medium text-gray-500 uppercase tracking-wide mb-2">
                关键要点
              </h5>
              <ul className="space-y-1">
                {section.keyPoints.map((point, i) => (
                  <li key={i} className="flex items-start gap-2 text-sm text-gray-700">
                    <span className="text-blue-500 mt-0.5 shrink-0">•</span>
                    <span>{point}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Content preview */}
          {isCompleted && section.content ? (
            <div>
              <h5 className="text-xs font-medium text-gray-500 uppercase tracking-wide mb-2">
                内容预览
              </h5>
              <div className="prose prose-sm max-w-none text-gray-700 bg-gray-50 rounded-lg p-4 max-h-48 overflow-y-auto">
                <div
                  dangerouslySetInnerHTML={{
                    __html: renderMarkdownPreview(section.content),
                  }}
                />
              </div>
            </div>
          ) : (
            <div className="text-sm text-gray-400 italic py-2">
              内容 {section.status === "EXPANDING" ? "生成中..." : "尚未生成"}
            </div>
          )}

          {/* Regenerate section */}
          {isCompleted && (
            <div className="pt-2 border-t border-gray-100">
              {!showFeedback ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setShowFeedback(true)}
                  disabled={isRegenerating}
                  className="text-gray-600"
                >
                  <svg className="w-4 h-4 mr-1.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                    />
                  </svg>
                  重新生成
                </Button>
              ) : (
                <div className="space-y-2">
                  <Textarea
                    value={feedback}
                    onChange={(e) => setFeedback(e.target.value)}
                    placeholder="请输入修改意见，说明需要如何改进此小节内容..."
                    rows={3}
                    className="text-sm"
                  />
                  <div className="flex gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setShowFeedback(false);
                        setFeedback("");
                      }}
                      disabled={submitting}
                    >
                      取消
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={handleSubmit}
                      disabled={submitting || isRegenerating}
                    >
                      {submitting ? "提交中..." : "确认重新生成"}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function renderMarkdownPreview(markdown: string): string {
  if (!markdown) return "";

  const safeMarkdown = escapeHtml(markdown);

  // Extract fenced code blocks first to preserve newlines inside them
  const codeBlocks: string[] = [];
  const withoutCodeBlocks = safeMarkdown.replace(
    /```(\w+)?\n([\s\S]*?)```/g,
    (_match, lang, code) => {
      const placeholder = `__CODE_BLOCK_PLACEHOLDER_${codeBlocks.length}__`;
      const safeLang = lang ? escapeHtml(lang) : "";
      codeBlocks.push(
        `<pre class="bg-gray-800 text-white p-3 rounded-lg overflow-x-auto my-3 text-xs"><code${
          safeLang ? ` class="language-${safeLang}"` : ""
        }>${code}</code></pre>`,
      );
      return placeholder;
    },
  );

  let html = withoutCodeBlocks
    .replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>")
    .replace(/`([^`]+)`/g, '<code class="bg-gray-200 px-1.5 py-0.5 rounded text-xs">$1</code>')
    .replace(/^### (.*$)/gim, '<h4 class="text-sm font-semibold mt-3 mb-1">$1</h4>')
    .replace(/^## (.*$)/gim, '<h3 class="text-sm font-semibold mt-4 mb-2">$1</h3>')
    .replace(/^# (.*$)/gim, '<h2 class="text-base font-bold mt-4 mb-2">$1</h2>')
    .replace(/^\* (.*$)/gim, '<li class="ml-3 list-disc text-sm">$1</li>')
    .replace(/^(\d+)\. (.*$)/gim, '<li class="ml-3 list-decimal text-sm">$2</li>')
    .replace(/\n\n/g, "</p><p class='mb-2'>")
    .replace(/\n/g, "<br/>");

  // Restore code blocks
  codeBlocks.forEach((block, i) => {
    html = html.replace(`__CODE_BLOCK_PLACEHOLDER_${i}__`, block);
  });

  return `<p class='mb-2'>${html}</p>`;
}

export function ChapterReviewPanel({
  chapterIndex,
  chapterTitle,
  chapterContent,
  sections,
  totalChapters,
  onApprove,
  onRegenerateChapter,
  onRegenerateSection,
  isProcessing = false,
  reviewAction,
}: ChapterReviewPanelProps) {
  const [chapterFeedback, setChapterFeedback] = useState("");
  const [showChapterFeedback, setShowChapterFeedback] = useState(false);
  const [regeneratingSectionId, setRegeneratingSectionId] = useState<string | null>(null);

  const completedCount = sections.filter((s) => s.status === "COMPLETED").length;
  const progress = sections.length > 0 ? (completedCount / sections.length) * 100 : 0;

  const handleSectionRegenerate = async (sectionId: string, feedback: string) => {
    setRegeneratingSectionId(sectionId);
    try {
      await onRegenerateSection(sectionId, feedback);
    } finally {
      setRegeneratingSectionId(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Chapter header */}
      <Card>
        <CardContent className="pt-6">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-3">
              <div className="flex items-center justify-center w-10 h-10 rounded-full bg-blue-100 text-blue-600 font-semibold text-sm">
                {chapterIndex + 1}
              </div>
              <div>
                <h2 className="text-lg font-semibold text-gray-900">{chapterTitle}</h2>
                <p className="text-sm text-gray-500">
                  第 {chapterIndex + 1} / {totalChapters} 章
                </p>
              </div>
            </div>
            <div className="text-right">
              <p className="text-sm font-medium text-gray-700">
                {completedCount} / {sections.length} 小节
              </p>
              <p className="text-xs text-gray-500">已完成</p>
            </div>
          </div>

          {/* Progress bar */}
          <div className="w-full bg-gray-100 rounded-full h-1.5">
            <div
              className="bg-blue-500 h-1.5 rounded-full transition-all duration-300"
              style={{ width: `${progress}%` }}
            />
          </div>
        </CardContent>
      </Card>

      {/* Sections list */}
      <Card>
        <CardHeader>
          <CardTitle>小节内容</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {sections.map((section) => (
            <SectionAccordion
              key={section.id}
              section={section}
              onRegenerate={(feedback) => handleSectionRegenerate(section.id, feedback)}
              isRegenerating={isProcessing && regeneratingSectionId === section.id}
            />
          ))}
        </CardContent>
      </Card>

      {/* Chapter actions */}
      <Card>
        <CardHeader>
          <CardTitle>审核操作</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Resume warning */}
          {reviewAction === "APPROVE" && (
            <div className="p-3 bg-orange-50 border border-orange-200 rounded-lg">
              <p className="text-sm text-orange-700 mb-2">
                该审核已通过，但流程可能未继续
              </p>
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  // This would trigger a force resume - but for now just show it
                }}
                disabled={isProcessing}
              >
                强制继续流程
              </Button>
            </div>
          )}

          {/* Chapter feedback */}
          {!showChapterFeedback ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowChapterFeedback(true)}
              className="text-gray-600"
            >
              <svg className="w-4 h-4 mr-1.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M7 8h10M7 12h4m1 8l-4-4H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-3l-4 4z"
                />
              </svg>
              添加章节修改意见
            </Button>
          ) : (
            <Textarea
              value={chapterFeedback}
              onChange={(e) => setChapterFeedback(e.target.value)}
              placeholder="请输入章节修改意见，说明需要如何改进章节内容..."
              rows={3}
            />
          )}

          {/* Action buttons */}
          <div className="flex gap-3 pt-2">
            <Button
              variant="success"
              className="flex-1"
              onClick={() => onApprove(chapterFeedback)}
              disabled={isProcessing}
            >
              <svg className="w-4 h-4 mr-1.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M5 13l4 4L19 7"
                />
              </svg>
              {isProcessing ? "处理中..." : "全部通过"}
            </Button>
            <Button
              variant="primary"
              className="flex-1"
              onClick={() => onRegenerateChapter(chapterFeedback)}
              disabled={isProcessing}
            >
              <svg className="w-4 h-4 mr-1.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                />
              </svg>
              {isProcessing ? "处理中..." : "重新生成章节"}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
