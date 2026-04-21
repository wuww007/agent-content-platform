"use client";

import { useState, useEffect, useCallback } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  Card,
  CardHeader,
  CardTitle,
  CardContent,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/page-header";
import { Textarea } from "@/components/ui/textarea";
import { ReviewNav } from "@/components/admin/review-nav";
import { ChapterTabs } from "@/components/admin/chapter-tabs";
import { ExerciseCard } from "@/components/admin/exercise-card";

interface Chapter {
  id: string;
  order: number;
  title: string;
  content: string;
  description: string;
  estimatedTime: number;
}

interface SearchResult {
  title: string;
  url: string;
  snippet: string;
  isOfficial: boolean;
  domainScore: number;
}

interface ChapterOutline {
  order: number;
  title: string;
  description: string;
  estimatedReadTime: number;
  keyPoints?: string[];
}

interface Exercise {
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

interface ChapterReviewData {
  chapterIndex?: number;
  chapterId?: string;
  chapterTitle?: string;
  chapterContent?: string;
}

interface ReviewData {
  searchResults?: SearchResult[];
  totalFound?: number;
  selectedCount?: number;
  chapterCount?: number;
  chapters?: ChapterOutline[];
  chapterIndex?: number;
  chapterId?: string;
  chapterTitle?: string;
  chapterContent?: string;
  exercises?: Exercise[];
}

interface Review {
  id: string;
  stage: string;
  reviewData: ReviewData;
  action: string | null;
  comment: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  createdAt: string;
  generation: {
    id: string;
    topic: string;
    targetAudience: string;
    status: string;
    chapters?: Chapter[];
  };
}

interface PendingReviewSummary {
  id: string;
  stage: string;
}

const stageLabels: Record<string, string> = {
  REQUIREMENT_CLARIFICATION: "需求澄清",
  RESEARCH_REVIEW: "搜索结果审核",
  OUTLINE_REVIEW: "大纲审核",
  CHAPTER_REVIEW: "章节内容审核",
  EXERCISE_REVIEW: "练习题审核",
};

export default function ReviewDetailPage() {
  const params = useParams();
  const router = useRouter();
  const id = params.id as string;

  const [review, setReview] = useState<Review | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [comment, setComment] = useState("");
  const [pendingReviews, setPendingReviews] = useState<PendingReviewSummary[]>([]);
  const [pendingLoading, setPendingLoading] = useState(true);
  const [activeChapterId, setActiveChapterId] = useState<string | undefined>();

  const fetchReview = useCallback(async () => {
    try {
      const res = await fetch(`/api/admin/reviews/${id}`);
      const data = await res.json();
      setReview(data.review);
    } catch (_error) {
      console.error("Failed to fetch review:", _error);
    } finally {
      setLoading(false);
    }
  }, [id]);

  const fetchPendingReviews = useCallback(async () => {
    if (!review) return;
    setPendingLoading(true);
    try {
      const res = await fetch(
        `/api/admin/reviews?stage=${review.stage}&status=pending`
      );
      const data = await res.json();
      setPendingReviews(data.reviews || []);
    } catch (_error) {
      console.error("Failed to fetch pending reviews:", _error);
    } finally {
      setPendingLoading(false);
    }
  }, [review]);

  useEffect(() => {
    fetchReview();
  }, [fetchReview]);

  useEffect(() => {
    fetchPendingReviews();
  }, [fetchPendingReviews]);

  useEffect(() => {
    if (review?.reviewData?.chapterId) {
      setActiveChapterId(review.reviewData.chapterId);
    }
  }, [review?.reviewData?.chapterId]);

  const currentIndex = pendingReviews.findIndex((r) => r.id === id);
  const prevId = currentIndex > 0 ? pendingReviews[currentIndex - 1].id : null;
  const nextId =
    currentIndex >= 0 && currentIndex < pendingReviews.length - 1
      ? pendingReviews[currentIndex + 1].id
      : null;

  const handleAction = async (action: "APPROVE" | "REJECT" | "REGENERATE") => {
    if (!review) return;

    if (action === "REGENERATE" && !comment.trim()) {
      alert("重新生成需要提供修改意见");
      return;
    }

    setActionLoading(true);
    try {
      const res = await fetch(`/api/admin/reviews/${id}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          comment: comment || undefined,
        }),
      });

      if (res.ok) {
        router.push("/admin/reviews");
      } else {
        const errorData = await res.json();
        alert(errorData.error || "操作失败");
      }
    } catch {
      alert("网络错误");
    } finally {
      setActionLoading(false);
    }
  };

  const handleForceResume = async () => {
    if (!review) return;

    if (!confirm("确定要强制继续流程吗？这会重新触发工作流执行。")) {
      return;
    }

    setActionLoading(true);
    try {
      const res = await fetch(`/api/admin/reviews/${id}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "FORCE_RESUME",
        }),
      });

      if (res.ok) {
        const data = await res.json();
        alert(data.message || "已触发流程继续");
        router.push("/admin/reviews");
      } else {
        const errorData = await res.json();
        alert(errorData.error || "操作失败");
      }
    } catch {
      alert("网络错误");
    } finally {
      setActionLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="p-8 text-center text-gray-500">加载中...</div>
    );
  }

  if (!review) {
    return (
      <div className="p-8 text-center text-gray-500">审核记录不存在</div>
    );
  }

  const isProcessed = !!review.action;

  return (
    <div className="p-8">
      {/* Header */}
      <div className="mb-6">
        <PageHeader
          backHref="/admin/reviews"
          backLabel="返回审核列表"
          title={stageLabels[review.stage] || review.stage}
        />
      </div>

      {/* Pagination Nav */}
      {!pendingLoading && pendingReviews.length > 0 && (
        <div className="mb-6">
          <ReviewNav
            prevId={prevId}
            nextId={nextId}
            currentIndex={currentIndex === -1 ? 0 : currentIndex}
            total={pendingReviews.length}
          />
        </div>
      )}

      {/* Course Info - for research review stage matching design */}
      {review.stage === "RESEARCH_REVIEW" && (
        <Card className="mb-6">
          <CardHeader>
            <CardTitle>课程信息</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-8">
              <div className="space-y-1">
                <p className="text-sm text-gray-500">主题</p>
                <p className="text-base font-medium text-gray-900">{review.generation.topic}</p>
              </div>
              <div className="space-y-1">
                <p className="text-sm text-gray-500">目标受众</p>
                <p className="text-base font-medium text-gray-900">{review.generation.targetAudience}</p>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Review Content - Different based on stage */}
      <Card className="mb-6">
        <CardHeader>
          <CardTitle>审核内容</CardTitle>
        </CardHeader>
        <CardContent>
          {renderReviewContent(review, activeChapterId, setActiveChapterId)}
        </CardContent>
      </Card>

      {/* Action Section */}
      {!isProcessed ? (
        <Card className="mb-6">
          <CardHeader>
            <CardTitle>审核操作</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm font-medium text-gray-700 mb-2">
              审核意见 / 拒绝原因
            </p>
            <Textarea
              data-testid="admin-comment-input"
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="请输入审核意见，重新生成时必填"
              aria-label="审核意见"
              className="mb-4"
              rows={4}
            />

            <div className="flex gap-4">
              <Button
                data-testid="admin-approve-btn"
                variant="success"
                className="flex-1 py-3"
                onClick={() => handleAction("APPROVE")}
                disabled={actionLoading}
              >
                {actionLoading ? "处理中..." : "通过"}
              </Button>
              {review.stage === "CHAPTER_REVIEW" ? (
                <Button
                  data-testid="admin-regenerate-btn"
                  variant="primary"
                  className="flex-1 py-3"
                  onClick={() => handleAction("REGENERATE")}
                  disabled={actionLoading}
                >
                  {actionLoading ? "处理中..." : "重新生成内容"}
                </Button>
              ) : (
                <>
                  <Button
                    data-testid="admin-regenerate-btn"
                    variant="primary"
                    className="flex-1 py-3"
                    onClick={() => handleAction("REGENERATE")}
                    disabled={actionLoading}
                  >
                    {actionLoading ? "处理中..." : "重新生成"}
                  </Button>
                  <Button
                    data-testid="admin-reject-btn"
                    variant="danger"
                    className="flex-1 py-3"
                    onClick={() => handleAction("REJECT")}
                    disabled={actionLoading}
                  >
                    {actionLoading ? "处理中..." : "拒绝"}
                  </Button>
                </>
              )}
            </div>
          </CardContent>
        </Card>
      ) : (
        <Card className="bg-gray-50 mb-6">
          <CardHeader>
            <CardTitle>审核结果</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              <p>
                <span className="text-gray-500">操作：</span>
                <span
                  className={`font-medium ${
                    review.action === "APPROVE"
                      ? "text-green-600"
                      : review.action === "REJECT"
                      ? "text-red-600"
                      : "text-blue-600"
                  }`}
                >
                  {review.action === "APPROVE"
                    ? "已通过"
                    : review.action === "REJECT"
                    ? "已拒绝"
                    : "已请求重新生成"}
                </span>
              </p>
              {review.comment && (
                <p>
                  <span className="text-gray-500">意见：</span>
                  {review.comment}
                </p>
              )}
              <p>
                <span className="text-gray-500">审核人：</span>
                {review.reviewedBy}
              </p>
              <p>
                <span className="text-gray-500">审核时间：</span>
                {review.reviewedAt
                  ? new Date(review.reviewedAt).toLocaleString("zh-CN")
                  : "-"}
              </p>
            </div>

            {/* 强制继续按钮 - 用于处理流程中断的情况 */}
            {review.action === "APPROVE" && (
              <div className="mt-6 pt-6 border-t border-gray-200">
                <p className="text-sm text-gray-500 mb-3">
                  如果流程未继续，可点击强制继续：
                </p>
                <Button
                  data-testid="admin-force-resume-btn"
                  variant="secondary"
                  onClick={() => handleForceResume()}
                  disabled={actionLoading}
                >
                  {actionLoading ? "处理中..." : "强制继续流程"}
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Generation Summary */}
      <div className="p-4 rounded-lg border bg-gray-50 space-y-1">
        <p className="text-sm text-gray-700">
          {`主题: ${review.generation.topic}`}
        </p>
        <p className="text-sm text-gray-600">
          {`受众: ${review.generation.targetAudience}`}
        </p>
        {review.stage === "RESEARCH_REVIEW" && (
          <p className="text-sm text-gray-600">
            {`来源: ${review.reviewData?.totalFound || 0} 条结果`}
          </p>
        )}
        {review.stage === "OUTLINE_REVIEW" && (
          <p className="text-sm text-gray-600">
            {`共 ${review.reviewData?.chapterCount || review.reviewData?.chapters?.length || 0} 章`}
          </p>
        )}
        {review.stage === "CHAPTER_REVIEW" && (
          <p className="text-sm text-gray-600">
            {`当前: 第 ${(review.reviewData?.chapterIndex ?? 0) + 1}/${review.generation.chapters?.length || 0} 章`}
          </p>
        )}
        {review.stage === "EXERCISE_REVIEW" && (
          <p className="text-sm text-gray-600">
            {`题目: ${review.reviewData?.exercises?.length || 0} 道`}
          </p>
        )}
      </div>
    </div>
  );
}

function renderReviewContent(
  review: Review,
  activeChapterId: string | undefined,
  setActiveChapterId: (id: string) => void
) {
  const { stage, reviewData, generation } = review;

  switch (stage) {
    case "RESEARCH_REVIEW":
      return <ResearchReviewContent data={reviewData} />;
    case "OUTLINE_REVIEW":
      return <OutlineReviewContent data={reviewData} />;
    case "CHAPTER_REVIEW":
      return (
        <ChapterReviewContent
          data={reviewData}
          chapters={generation.chapters}
          activeChapterId={activeChapterId}
          onChapterSelect={setActiveChapterId}
        />
      );
    case "EXERCISE_REVIEW":
      return <ExerciseReviewContent data={reviewData} />;
    case "REQUIREMENT_CLARIFICATION":
      return (
        <div className="text-sm text-gray-600">
          此任务处于需求澄清阶段，请引导用户在任务详情页完成澄清。
        </div>
      );
    default:
      return (
        <pre className="text-sm text-gray-600 overflow-auto">
          {JSON.stringify(reviewData, null, 2)}
        </pre>
      );
  }
}

function ResearchReviewContent({ data }: { data: ReviewData }) {
  const searchResults = data?.searchResults || [];

  return (
    <div>
      <div className="mb-4 text-sm text-gray-500">
        {`共 ${data?.totalFound || 0} 条搜索结果，选中 ${data?.selectedCount ?? searchResults.length} 条高质量来源`}
      </div>
      <div className="space-y-3 max-h-96 overflow-y-auto">
        {searchResults.map((result: SearchResult, index: number) => (
          <Card
            key={index}
            className={`${
              result.isOfficial
                ? "bg-purple-50 border-purple-200"
                : "bg-gray-50 border-gray-200"
            }`}
          >
            <div className="flex items-center gap-2 mb-1">
              {result.isOfficial && (
                <Badge variant="purple">官方</Badge>
              )}
              <span className="text-xs text-gray-400">
                {`可信度: ${result.domainScore}/100`}
              </span>
            </div>
            <h4 className="font-medium text-gray-900">{result.title}</h4>
            <p className="text-sm text-gray-600 mt-1">{result.snippet}</p>
            <a
              href={result.url}
              target="_blank"
              rel="noopener noreferrer"
              className="text-sm text-blue-600 hover:underline mt-1 block"
            >
              {result.url}
            </a>
          </Card>
        ))}
      </div>
    </div>
  );
}

function OutlineReviewContent({ data }: { data: ReviewData }) {
  const chapters = data?.chapters || [];

  return (
    <div>
      <div className="mb-4 text-sm text-gray-500">
        {`共 ${data?.chapterCount || chapters.length} 章`}
      </div>
      <div className="space-y-4">
        {chapters.map((chapter: ChapterOutline, index: number) => (
          <div
            key={index}
            className="bg-gray-50 border-gray-200 rounded-lg border p-4"
          >
            <h4 className="font-medium text-gray-900 text-lg">
              {`第 ${chapter.order} 章：${chapter.title}`}
            </h4>
            <p className="text-sm text-gray-600 mt-1">
              {`预计 ${chapter.estimatedReadTime} 分钟 · ${chapter.description}`}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}

function ExerciseReviewContent({ data }: { data: ReviewData }) {
  const exercises = data?.exercises || [];

  return (
    <div>
      <div className="mb-4 text-sm text-gray-500">
        {`共 ${exercises.length} 道练习题`}
      </div>
      <div className="space-y-4 max-h-[600px] overflow-y-auto pr-2">
        {exercises.map((exercise, index) => (
          <ExerciseCard
            key={exercise.id || index}
            exercise={exercise}
            index={index}
          />
        ))}
      </div>
    </div>
  );
}

function ChapterReviewContent({
  data,
  chapters,
  activeChapterId,
  onChapterSelect,
}: {
  data: ChapterReviewData;
  chapters?: Chapter[];
  activeChapterId?: string;
  onChapterSelect?: (id: string) => void;
}) {
  const currentChapterIndex = data?.chapterIndex ?? 0;
  const currentChapterId = data?.chapterId;
  const effectiveChapterId = activeChapterId || currentChapterId;

  // 按 order 排序章节
  const sortedChapters = chapters
    ? [...chapters].sort((a, b) => a.order - b.order)
    : [];

  const activeChapter = sortedChapters.find((c) => c.id === effectiveChapterId);

  return (
    <div>
      {/* 章节导航标签 */}
      {sortedChapters.length > 0 && (
        <div className="mb-6">
          <h4 className="text-sm font-medium text-gray-700 mb-3">
            {`章节列表（共 ${sortedChapters.length} 章）`}
          </h4>
          <ChapterTabs
            chapters={sortedChapters.map((c) => ({
              id: c.id,
              order: c.order,
              title: c.title,
            }))}
            activeId={effectiveChapterId}
            onSelect={onChapterSelect}
          />
        </div>
      )}

      {/* 当前审核章节内容 */}
      <div id={`chapter-${effectiveChapterId}`} className="scroll-mt-4">
        <div className="mb-4 flex items-center gap-2">
          <Badge variant="blue">当前审核</Badge>
          <h3 className="font-medium text-gray-900">
            {`第${activeChapter?.order ?? currentChapterIndex + 1}章：${activeChapter?.title || data?.chapterTitle || "章节内容"}`}
          </h3>
        </div>
        <div className="prose prose-sm max-w-none bg-gray-50 rounded-lg border p-6 overflow-auto max-h-96">
          <div
            dangerouslySetInnerHTML={{
              __html: renderMarkdown(data?.chapterContent || ""),
            }}
          />
        </div>
      </div>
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

// Simple markdown to HTML converter
function renderMarkdown(markdown: string): string {
  if (!markdown) return "";

  const safeMarkdown = escapeHtml(markdown);

  // Extract code blocks first to preserve newlines inside them
  const codeBlocks: string[] = [];
  const withoutCodeBlocks = safeMarkdown.replace(
    /```(\w+)?\n([\s\S]*?)```/g,
    (_match, lang, code) => {
      const placeholder = `__CODE_BLOCK_PLACEHOLDER_${codeBlocks.length}__`;
      const safeLang = lang ? escapeHtml(lang) : "";
      codeBlocks.push(
        `<pre class="bg-gray-800 text-white p-4 rounded-lg overflow-x-auto my-4"><code${
          safeLang ? ` class="language-${safeLang}"` : ""
        }>${code}</code></pre>`
      );
      return placeholder;
    }
  );

  let html = withoutCodeBlocks
    // Headers
    .replace(/^### (.*$)/gim, "<h3 class=\"text-lg font-semibold mt-4 mb-2\">$1</h3>")
    .replace(/^## (.*$)/gim, "<h2 class=\"text-xl font-semibold mt-6 mb-3\">$1</h2>")
    .replace(/^# (.*$)/gim, "<h1 class=\"text-2xl font-bold mt-8 mb-4\">$1</h1>")
    // Bold
    .replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>")
    // Inline code
    .replace(/`([^`]+)`/g, '<code class="bg-gray-200 px-1.5 py-0.5 rounded text-sm">$1</code>')
    // Lists
    .replace(/^\* (.*$)/gim, "<li class=\"ml-4\">$1</li>")
    .replace(/(<li.*<\/li>\n?)+/g, "<ul class=\"list-disc my-2\">$&</ul>")
    // Paragraphs
    .replace(/\n/gim, "<br />");

  // Restore code blocks
  codeBlocks.forEach((block, i) => {
    html = html.replace(`__CODE_BLOCK_PLACEHOLDER_${i}__`, block);
  });

  return html;
}
