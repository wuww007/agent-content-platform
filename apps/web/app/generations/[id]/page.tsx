"use client";

import { useState, useEffect, useCallback } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  Card,
  CardHeader,
  CardTitle,
  CardContent,
  CardFooter,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge, BadgeProps } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { ProgressBar } from "@/components/ui/progress-bar";
import { cn } from "@/lib/utils";
import { GenerationLayout } from "@/components/generations/generation-layout";
import { QuestionCard } from "@/components/generations/question-card";
import { SchemeCard } from "@/components/generations/scheme-card";
import { ResearchResultCard } from "@/components/generations/research-result-card";
import { ChapterList } from "@/components/generations/chapter-list";
import { StatusState } from "@/components/generations/status-state";
import { ChapterReviewPanel } from "@/components/generations/chapter-review-panel";

interface Chapter {
  id: string;
  order: number;
  title: string;
  aiGenerationStatus: string;
  revisionCount: number;
}

interface SearchResult {
  title: string;
  url: string;
  snippet: string;
  isOfficial: boolean;
  domainScore: number;
  sourceType: string;
  matchedSource?: string;
}

interface Section {
  id: string;
  order: number;
  title: string;
  keyPoints: string[];
  status: string;
  targetLength: number | null;
  content?: string | null;
}

interface ReviewData {
  searchResults?: SearchResult[];
  totalFound?: number;
  selectedCount?: number;
  officialCount?: number;
  type?: string;
  schemes?: TutorialScheme[];
  questions?: ClarificationQuestion[];
  chapterCount?: number;
  chapters?: {
    order: number;
    title: string;
    description: string;
    estimatedReadTime: number;
    keyPoints?: string[];
  }[];
  chapterIndex?: number;
  chapterId?: string;
  chapterTitle?: string;
  chapterContent?: string;
  sections?: Section[];
}

interface ClarificationQuestion {
  id: string;
  text: string;
  type: "single_choice" | "multiple_choice" | "text";
  options?: { value: string; label: string }[];
}

interface TutorialScheme {
  id: string;
  title: string;
  description: string;
  targetAudience: string;
  learningObjectives: string[];
  estimatedDuration: string;
  prerequisites: string[];
  searchKeywords: string[];
}

interface GenerationDetail {
  id: string;
  topic: string;
  targetAudience: string;
  status: string;
  createdAt: string;
  courseId: string | null;
  chapterCount: number;
  currentReviewStage?: string;
  courseStatus?: string;
  readyChapterCount?: number;
  totalChapterCount?: number;
  isCourseGenerating?: boolean;
  currentChapterIndex?: number;
  currentChapterSections?: Section[] | null;
  chapters: Chapter[];
  skillDescription?: string;
  pendingReview?: {
    id: string;
    stage: string;
    reviewData: ReviewData;
    action?: string;
    comment?: string;
    reviewedBy?: string;
    reviewedAt?: string;
    createdAt: string;
  };
  clarificationQuestions?: ClarificationQuestion[];
  clarificationAnswers?: Record<string, string>;
  proposedSchemes?: TutorialScheme[];
  estimatedDuration?: string;
  rejectionReason?: string;
  errorMessage?: string;
  researchApproved?: boolean;
  outlineApproved?: boolean;
  chaptersApproved?: boolean;
  exercisesApproved?: boolean;
}

const restartOptions = [
  { value: "RESEARCHING", label: "从研究开始（全新生成）" },
  { value: "PLANNING", label: "从规划开始（跳过研究）" },
  { value: "WRITING", label: "从写作开始（跳过研究、规划）" },
  { value: "VALIDATING", label: "从验证开始（跳过写作）" },
  { value: "GENERATING_EXERCISES", label: "从习题生成开始（仅重新生成习题）" },
];

const statusMap: Record<string, { label: string }> = {
  RESEARCHING: { label: "研究中" },
  PLANNING: { label: "规划中" },
  WRITING: { label: "写作中" },
  VALIDATING: { label: "验证中" },
  PENDING_REVIEW: { label: "待审核" },
  GENERATING_EXERCISES: { label: "生成练习中" },
  APPROVED: { label: "已通过" },
  REJECTED: { label: "已拒绝" },
  FAILED: { label: "失败" },
};

const stageLabels: Record<string, string> = {
  REQUIREMENT_CLARIFICATION: "需求澄清",
  RESEARCH_REVIEW: "搜索结果审核",
  OUTLINE_REVIEW: "大纲审核",
  CHAPTER_REVIEW: "章节内容审核",
  EXERCISE_REVIEW: "练习题审核",
};

const statusToBadgeVariant: Record<
  string,
  | "blue"
  | "green"
  | "yellow"
  | "red"
  | "purple"
  | "pink"
  | "amber"
  | "indigo"
  | "gray"
> = {
  RESEARCHING: "blue",
  PLANNING: "pink",
  WRITING: "amber",
  VALIDATING: "indigo",
  PENDING_REVIEW: "yellow",
  GENERATING_EXERCISES: "purple",
  APPROVED: "green",
  REJECTED: "red",
  FAILED: "gray",
};

export default function GenerationDetailPage() {
  const params = useParams();
  const router = useRouter();
  const id = params.id as string;

  const [generation, setGeneration] = useState<GenerationDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [reviewComment, setReviewComment] = useState("");
  const [restartFrom, setRestartFrom] = useState<string>("RESEARCHING");
  const [clarificationAnswers, setClarificationAnswers] = useState<
    Record<string, string>
  >({});
  const [submittingClarification, setSubmittingClarification] = useState(false);
  const [selectedSchemeId, setSelectedSchemeId] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [processingAfterClarification, setProcessingAfterClarification] =
    useState(false);
  const [toast, setToast] = useState<{
    message: string;
    type: "success" | "error";
  } | null>(null);

  // 从服务端数据推断是否正在处理澄清答案（兼容刷新页面场景）
  const isProcessingClarification =
    processingAfterClarification ||
    (!!generation?.clarificationAnswers &&
      Object.keys(generation.clarificationAnswers).length > 0 &&
      generation?.currentReviewStage === "REQUIREMENT_CLARIFICATION" &&
      generation?.pendingReview?.reviewData?.type !== "schemes" &&
      generation?.status === "PENDING_REVIEW");

  const showToast = (message: string, type: "success" | "error") => {
    setToast({ message, type });
  };

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3000);
    return () => clearTimeout(t);
  }, [toast]);

  const fetchGeneration = useCallback(async () => {
    try {
      const res = await fetch(`/api/status/${id}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setGeneration(data);

      // 如果澄清答案已提交且后端已推进到下一阶段，重置处理中状态
      if (processingAfterClarification) {
        const hasSchemes =
          data.pendingReview?.reviewData?.type === "schemes" ||
          data.proposedSchemes?.length > 0;
        const stageAdvanced =
          data.currentReviewStage !== "REQUIREMENT_CLARIFICATION" ||
          data.status !== "PENDING_REVIEW";
        if (hasSchemes || stageAdvanced) {
          setProcessingAfterClarification(false);
        }
      }
    } catch {
      showToast("加载详情失败", "error");
    } finally {
      setLoading(false);
    }
  }, [id, processingAfterClarification]);

  useEffect(() => {
    fetchGeneration();
    const terminalStatuses = ["APPROVED", "REJECTED", "FAILED"];
    if (terminalStatuses.includes(generation?.status || "")) return;
    const interval = setInterval(fetchGeneration, 10000);
    return () => clearInterval(interval);
  }, [fetchGeneration, generation?.status]);

  const handleReview = async (action: "approve" | "reject" | "revise") => {
    if (!generation) return;
    const review = generation.pendingReview;
    if (!review) {
      showToast("没有待审核的内容", "error");
      return;
    }

    const body: Record<string, string> = {
      reviewId: review.id,
      action:
        action === "approve"
          ? "APPROVE"
          : action === "reject"
            ? "REJECT"
            : "REGENERATE",
    };
    if (reviewComment) body.comment = reviewComment;

    setActionLoading(true);
    try {
      const res = await fetch(`/api/review/${generation.id}/submit-review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      if (res.ok) {
        showToast(
          action === "revise" ? "重新生成任务已创建" : "操作成功",
          "success",
        );
        setReviewComment("");
        setRestartFrom("RESEARCHING");
        fetchGeneration();
      } else if (res.status === 409) {
        const data = await res.json();
        showToast(data.error || "任务正在处理中，请稍后再试", "error");
      } else {
        const data = await res.json();
        showToast(data.error || "操作失败", "error");
      }
    } catch {
      showToast("网络错误", "error");
    } finally {
      setActionLoading(false);
    }
  };

  const handleClarificationSubmit = async () => {
    if (!generation) return;
    const questions = generation.clarificationQuestions || [];
    const unanswered = questions.filter((q) => !clarificationAnswers[q.id]);
    if (unanswered.length > 0) {
      showToast("请回答所有问题", "error");
      return;
    }

    setSubmittingClarification(true);
    try {
      const res = await fetch(
        `/api/generations/${generation.id}/clarification`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ answers: clarificationAnswers }),
        },
      );

      if (res.ok) {
        showToast("回答已提交", "success");
        setClarificationAnswers({});
        setProcessingAfterClarification(true);
        fetchGeneration();
      } else {
        const data = await res.json();
        showToast(data.error || "提交失败", "error");
      }
    } catch {
      showToast("网络错误", "error");
    } finally {
      setSubmittingClarification(false);
    }
  };

  const handleClarificationSkip = async () => {
    if (!generation) return;
    if (!confirm("确定要跳过需求澄清吗？AI 将基于现有信息继续生成。")) return;

    setSubmittingClarification(true);
    try {
      const res = await fetch(
        `/api/generations/${generation.id}/clarification`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ skip: true }),
        },
      );

      if (res.ok) {
        showToast("已跳过澄清", "success");
        setProcessingAfterClarification(true);
        fetchGeneration();
      } else {
        const data = await res.json();
        showToast(data.error || "操作失败", "error");
      }
    } catch {
      showToast("网络错误", "error");
    } finally {
      setSubmittingClarification(false);
    }
  };

  const handleSchemeSelect = async () => {
    if (!generation || !selectedSchemeId) return;

    setSubmittingClarification(true);
    try {
      const res = await fetch(
        `/api/generations/${generation.id}/clarification/select`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ schemeId: selectedSchemeId }),
        },
      );

      if (res.ok) {
        showToast("方案已选择", "success");
        setSelectedSchemeId(null);
        setProcessingAfterClarification(true);
        fetchGeneration();
      } else {
        const data = await res.json();
        showToast(data.error || "选择失败", "error");
      }
    } catch {
      showToast("网络错误", "error");
    } finally {
      setSubmittingClarification(false);
    }
  };

  const handleSchemeRegenerate = async () => {
    if (!generation) return;
    if (!confirm("确定要重新生成方案吗？当前方案将被丢弃。")) return;

    setSubmittingClarification(true);
    try {
      const res = await fetch(
        `/api/generations/${generation.id}/clarification/regenerate`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
        },
      );

      if (res.ok) {
        showToast("正在重新生成方案...", "success");
        fetchGeneration();
      } else {
        const data = await res.json();
        showToast(data.error || "重新生成失败", "error");
      }
    } catch {
      showToast("网络错误", "error");
    } finally {
      setSubmittingClarification(false);
    }
  };

  const handleRetry = async () => {
    if (!generation) return;

    // 根据任务实际进度推断失败前的阶段，决定从哪一步重新开始
    const restartFrom =
      !generation.researchApproved
        ? "RESEARCHING"
        : !generation.outlineApproved
          ? "PLANNING"
          : !generation.chaptersApproved
            ? "WRITING"
            : !generation.exercisesApproved
              ? "GENERATING_EXERCISES"
              : "VALIDATING";

    const stageLabel = restartOptions.find((o) => o.value === restartFrom)?.label;
    const confirmMsg =
      restartFrom === "WRITING"
        ? `确定要从写作阶段（第 ${(generation.currentChapterIndex || 0) + 1} 章）开始重新生成吗？`
        : `确定要从"${stageLabel}"开始重新生成吗？`;

    if (!confirm(confirmMsg)) return;

    setActionLoading(true);
    try {
      const res = await fetch(`/api/retry/${generation.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ restartFrom }),
      });

      const data = await res.json();
      if (res.ok) {
        showToast(data.message || "重试成功", "success");
        fetchGeneration();
      } else if (res.status === 409) {
        showToast(data.error || "任务正在处理中，请稍后再试", "error");
      } else {
        showToast(data.error || "重试失败", "error");
      }
    } catch {
      showToast("网络错误", "error");
    } finally {
      setActionLoading(false);
    }
  };

  const handleDelete = async () => {
    if (!generation) return;
    if (!confirm("确定要删除这个失败的任务吗？")) return;

    try {
      const res = await fetch(`/api/generations/${generation.id}`, {
        method: "DELETE",
      });

      if (res.ok) {
        showToast("删除成功", "success");
        router.push("/");
      } else {
        const data = await res.json();
        showToast(data.error || "删除失败", "error");
      }
    } catch {
      showToast("网络错误", "error");
    }
  };

  const handleRegenerateSection = async (sectionId: string, feedback: string) => {
    if (!generation) return;

    try {
      const res = await fetch(
        `/api/generations/${generation.id}/sections/${sectionId}/regenerate`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ feedback }),
        }
      );

      if (res.ok) {
        showToast("小节重新生成已提交", "success");
        fetchGeneration();
      } else if (res.status === 409) {
        const data = await res.json();
        showToast(data.error || "任务正在处理中，请稍后再试", "error");
      } else {
        const data = await res.json();
        showToast(data.error || "重新生成失败", "error");
      }
    } catch {
      showToast("网络错误", "error");
    }
  };

  const handleForceResume = async () => {
    if (!generation?.pendingReview) return;
    if (!confirm("确定要强制继续流程吗？这会重新触发工作流执行。")) return;

    setActionLoading(true);
    try {
      const res = await fetch(
        `/api/admin/reviews/${generation.pendingReview.id}/action`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "FORCE_RESUME" }),
        },
      );

      const data = await res.json();
      if (res.ok) {
        showToast(data.message || "已触发流程继续", "success");
        fetchGeneration();
      } else {
        const data = await res.json();
        showToast(data.error || "操作失败", "error");
      }
    } catch {
      showToast("网络错误", "error");
    } finally {
      setActionLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-gray-500">加载中...</div>
      </div>
    );
  }

  if (!generation) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-gray-500">任务不存在</div>
      </div>
    );
  }

  const stageLabel = generation.currentReviewStage
    ? stageLabels[generation.currentReviewStage]
    : statusMap[generation.status]?.label;

  const stageToBadge: Record<string, string> = {
    REQUIREMENT_CLARIFICATION: "yellow",
    RESEARCH_REVIEW: "purple",
    OUTLINE_REVIEW: "blue",
    CHAPTER_REVIEW: "green",
    EXERCISE_REVIEW: "amber",
  };
  const badgeVariant = generation.currentReviewStage
    ? stageToBadge[generation.currentReviewStage] || "gray"
    : statusToBadgeVariant[generation.status] || "gray";

  return (
    <>
      {/* Toast */}
      {toast && (
        <div
          data-testid="toast-message"
          role="status"
          aria-live="polite"
          className={`fixed bottom-4 right-4 px-6 py-3 rounded-lg text-white z-50 transition-opacity ${
            toast.type === "success" ? "bg-green-500" : "bg-red-500"
          }`}
        >
          {toast.message}
        </div>
      )}

      <GenerationLayout
        backHref="/"
        backLabel="返回列表"
        title={generation.topic}
        status={generation.status}
        currentReviewStage={generation.currentReviewStage}
        badge={
          stageLabel
            ? {
                label: stageLabel,
                variant: badgeVariant as NonNullable<BadgeProps["variant"]>,
              }
            : undefined
        }
      >
        {generation.isCourseGenerating && (
          <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg flex items-center gap-2 mb-6">
            <div className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
            <span className="text-sm text-amber-800">
              课程正在生成中，请等待完成后再进行操作
            </span>
          </div>
        )}

        {/* Main Content */}
        {renderMainContent()}
      </GenerationLayout>
    </>
  );

  function renderMainContent() {
    const { status, currentReviewStage } = generation!;

    // Centered status states
    if (status === "APPROVED") {
      const durationText = generation!.estimatedDuration
        ? `${generation!.totalChapterCount || 0} 个章节 · 预计 ${generation!.estimatedDuration}学习时长`
        : `${generation!.totalChapterCount || 0} 个章节`;
      return (
        <Card>
          <StatusState
            icon={
              <svg
                className="w-8 h-8"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M5 13l4 4L19 7"
                />
              </svg>
            }
            title="课程生成完成"
            description={durationText}
            actions={[
              {
                label: "查看完整课程",
                variant: "primary",
                href: "/",
              },
            ]}
          />
        </Card>
      );
    }

    if (status === "REJECTED") {
      const rejectDesc = generation!.rejectionReason
        ? `拒绝原因：${generation!.rejectionReason}`
        : generation!.pendingReview?.comment
          ? `拒绝原因：${generation!.pendingReview.comment}`
          : "该课程生成任务已被拒绝。如有需要，您可以重新创建课程。";
      return (
        <Card>
          <StatusState
            icon={
              <svg
                className="w-8 h-8"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M6 18L18 6M6 6l12 12"
                />
              </svg>
            }
            title="课程生成已被拒绝"
            description={rejectDesc}
            actions={[
              {
                label: "重新创建课程",
                variant: "primary",
                href: "/generations/new",
              },
            ]}
          />
        </Card>
      );
    }

    if (status === "FAILED") {
      const failDesc = generation!.errorMessage
        ? `错误信息：${generation!.errorMessage}`
        : "任务执行过程中出现错误，您可以选择重试生成。";
      return (
        <Card>
          <StatusState
            icon={
              <svg
                className="w-8 h-8"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
                />
              </svg>
            }
            title="课程生成失败"
            description={failDesc}
            actions={[
              {
                label: "重试生成",
                variant: "primary",
                onClick: handleRetry,
                disabled: generation!.isCourseGenerating,
                "data-testid": "failed-retry-btn",
              },
              {
                label: "删除任务",
                variant: "danger",
                onClick: handleDelete,
                disabled: generation!.isCourseGenerating,
                "data-testid": "failed-delete-btn",
              },
            ]}
          />
        </Card>
      );
    }

    if (
      [
        "RESEARCHING",
        "PLANNING",
        "VALIDATING",
        "GENERATING_EXERCISES",
      ].includes(status) ||
      (status === "WRITING" && !generation!.chapters?.length)
    ) {
      return (
        <Card>
          <StatusState
            icon={
              <svg
                className="w-8 h-8 animate-spin"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                />
              </svg>
            }
            title={statusMap[status]?.label || "处理中"}
            description="AI 正在生成课程内容..."
          />
          {!!generation!.totalChapterCount &&
            generation!.totalChapterCount > 0 && (
              <div className="px-6 pb-6">
                <ProgressBar
                  value={generation!.readyChapterCount || 0}
                  max={generation!.totalChapterCount}
                  label={`已完成 ${generation!.readyChapterCount || 0}/${generation!.totalChapterCount} 章`}
                />
              </div>
            )}
        </Card>
      );
    }

    // Default: show info + chapters + stage-specific content
    const showInfoCard = status !== "PENDING_REVIEW";

    return (
      <div className="space-y-6">
        {/* Info Card */}
        {showInfoCard && (
          <Card>
            <CardContent className="space-y-3 pt-6">
              <div className="flex items-center gap-2">
                <span className="w-20 text-gray-500">状态</span>
                <Badge variant={badgeVariant as BadgeProps["variant"]}>
                  {stageLabel || generation!.status}
                </Badge>
              </div>
              <div className="flex">
                <span className="w-20 text-gray-500">主题</span>
                <span className="text-gray-900">{generation!.topic}</span>
              </div>
              <div className="flex">
                <span className="w-20 text-gray-500 shrink-0">技能描述</span>
                <span className="text-gray-900 text-sm">
                  {generation!.skillDescription || "未提供"}
                </span>
              </div>
              <div className="flex">
                <span className="w-20 text-gray-500">受众</span>
                <span className="text-gray-900">
                  {generation!.targetAudience}
                </span>
              </div>
              <div className="flex">
                <span className="w-20 text-gray-500">创建时间</span>
                <span className="text-gray-900">
                  {new Date(generation!.createdAt).toLocaleString("zh-CN")}
                </span>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Chapter List or Current Chapter Sections */}
        {showInfoCard && generation!.chapters?.length > 0 && (
          status === "WRITING" && generation!.currentChapterSections?.length ? (
            <WritingSectionsPanel
              chapterIndex={generation!.currentChapterIndex ?? 0}
              chapterTitle={generation!.chapters[generation!.currentChapterIndex ?? 0]?.title || ""}
              sections={generation!.currentChapterSections}
              totalChapters={generation!.totalChapterCount ?? 0}
            />
          ) : (
            <Card>
              <CardHeader>
                <CardTitle>章节列表</CardTitle>
              </CardHeader>
              <CardContent>
                <ChapterList chapters={generation!.chapters} />
              </CardContent>
            </Card>
          )
        )}

        {/* Pending Review or Stage-specific Content */}
        {status === "PENDING_REVIEW" &&
          currentReviewStage === "REQUIREMENT_CLARIFICATION" && (
            <>
              {isProcessingClarification ? (
                <Card data-testid="processing-state">
                  <StatusState
                    icon={
                      <svg
                        className="w-8 h-8 animate-spin"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                        />
                      </svg>
                    }
                    title="处理中"
                    description="AI 正在根据您的回答生成教程方案，请稍候..."
                  />
                </Card>
              ) : (
                <>
                  <Card>
                    <CardHeader>
                      <CardTitle>需求澄清</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      {generation!.pendingReview?.reviewData?.type ===
                        "schemes" &&
                      generation!.pendingReview?.reviewData?.schemes ? (
                        <div className="space-y-3">
                          <h3 className="text-lg font-semibold text-gray-900">
                            请选择一个最符合您需求的教程方案
                          </h3>
                          {generation!.pendingReview.reviewData.schemes.map(
                            (scheme) => (
                              <SchemeCard
                                key={scheme.id}
                                scheme={scheme}
                                selected={selectedSchemeId === scheme.id}
                                onSelect={() => setSelectedSchemeId(scheme.id)}
                              />
                            ),
                          )}
                        </div>
                      ) : generation!.clarificationQuestions ? (
                        <div className="space-y-4">
                          <p className="text-sm text-gray-600">
                            为了更准确地生成教程，请回答以下问题
                          </p>
                          {generation!.clarificationQuestions.map((q) => (
                            <QuestionCard
                              key={q.id}
                              question={q}
                              value={clarificationAnswers[q.id] || ""}
                              onChange={(value) =>
                                setClarificationAnswers((prev) => ({
                                  ...prev,
                                  [q.id]: value,
                                }))
                              }
                            />
                          ))}
                        </div>
                      ) : (
                        <div className="text-sm text-gray-500">加载中...</div>
                      )}
                    </CardContent>
                  </Card>
                  <CardFooter className="flex flex-col gap-3 p-0">
                    {generation!.pendingReview?.reviewData?.type !==
                      "schemes" && (
                      <div className="flex gap-3 w-full">
                        <Button
                          data-testid="skip-clarification-btn"
                          variant="secondary"
                          className="flex-1"
                          onClick={handleClarificationSkip}
                          disabled={
                            submittingClarification ||
                            generation!.isCourseGenerating
                          }
                        >
                          {submittingClarification ? "处理中..." : "跳过"}
                        </Button>
                        <Button
                          data-testid="submit-clarification-btn"
                          variant="primary"
                          className="flex-1"
                          onClick={handleClarificationSubmit}
                          disabled={
                            submittingClarification ||
                            generation!.isCourseGenerating
                          }
                        >
                          {submittingClarification ? "提交中..." : "提交回答"}
                        </Button>
                      </div>
                    )}
                    {generation!.pendingReview?.reviewData?.type ===
                      "schemes" && (
                      <div className="flex gap-3 w-full">
                        <Button
                          data-testid="regenerate-schemes-btn"
                          variant="secondary"
                          className="flex-1"
                          onClick={handleSchemeRegenerate}
                          disabled={
                            submittingClarification ||
                            generation!.isCourseGenerating
                          }
                        >
                          {submittingClarification ? "处理中..." : "重新生成"}
                        </Button>
                        <Button
                          data-testid="select-scheme-btn"
                          variant="primary"
                          className="flex-1"
                          onClick={handleSchemeSelect}
                          disabled={
                            submittingClarification ||
                            !selectedSchemeId ||
                            generation!.isCourseGenerating
                          }
                        >
                          {submittingClarification ? "选择中..." : "确认选择"}
                        </Button>
                      </div>
                    )}
                  </CardFooter>
                </>
              )}
            </>
          )}

        {status === "PENDING_REVIEW" &&
          currentReviewStage === "RESEARCH_REVIEW" &&
          generation?.pendingReview && (
            <>
              <Card data-testid="research-review-card">
                <CardHeader>
                  <CardTitle>
                    AI 已检索到以下参考资料，请等待管理员审核
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  {generation!.pendingReview?.action === "APPROVE" && (
                    <div className="p-3 bg-orange-50 border border-orange-200 rounded-lg">
                      <p className="text-sm text-orange-700 mb-2">
                        该审核已通过，但流程可能未继续
                      </p>
                      <Button
                        data-testid="force-resume-btn"
                        variant="primary"
                        size="sm"
                        onClick={handleForceResume}
                        disabled={generation!.isCourseGenerating}
                      >
                        强制继续流程
                      </Button>
                    </div>
                  )}
                  <div className="space-y-3">
                    <div className="text-sm text-gray-500">
                      {`共 ${generation!.pendingReview?.reviewData?.totalFound || 0} 条搜索结果，选中 ${generation!.pendingReview?.reviewData?.selectedCount ?? generation!.pendingReview?.reviewData?.searchResults?.length ?? 0} 条高质量来源`}
                    </div>
                    <div className="space-y-3 max-h-96 overflow-y-auto">
                      {(
                        generation!.pendingReview?.reviewData?.searchResults ||
                        []
                      ).map((result, index) => (
                        <ResearchResultCard key={index} result={result} />
                      ))}
                    </div>
                  </div>
                </CardContent>
              </Card>
              {renderReviewActions()}
              <div className="flex justify-end">
                <p className="text-sm text-gray-500">审核结果将以邮件通知</p>
              </div>
            </>
          )}

        {status === "PENDING_REVIEW" &&
          !generation?.pendingReview && (
            <Card>
              <StatusState
                icon={
                  <svg
                    className="w-8 h-8 animate-spin"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                    />
                  </svg>
                }
                title="等待审核内容"
                description="AI 正在准备审核内容，请稍候..."
              />
            </Card>
          )}

        {status === "PENDING_REVIEW" &&
          currentReviewStage === "OUTLINE_REVIEW" &&
          generation?.pendingReview && (
            <>
              <Card data-testid="outline-review-card">
                <CardHeader>
                  <CardTitle>AI 已生成课程大纲，请等待管理员审核</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  {generation!.pendingReview?.action === "APPROVE" && (
                    <div className="p-3 bg-orange-50 border border-orange-200 rounded-lg">
                      <p className="text-sm text-orange-700 mb-2">
                        该审核已通过，但流程可能未继续
                      </p>
                      <Button
                        data-testid="force-resume-btn"
                        variant="primary"
                        size="sm"
                        onClick={handleForceResume}
                        disabled={generation!.isCourseGenerating}
                      >
                        强制继续流程
                      </Button>
                    </div>
                  )}
                  <div className="space-y-4">
                    {(
                      generation!.pendingReview?.reviewData?.chapters || []
                    ).map((chapter) => (
                      <div
                        key={chapter.order}
                        className="bg-gray-50 border border-gray-200 rounded-lg p-4 space-y-1"
                      >
                        <h4 className="font-medium text-gray-900 text-lg">
                          {`第 ${chapter.order} 章：${chapter.title}`}
                        </h4>
                        <p className="text-sm text-gray-600">
                          {`预计 ${chapter.estimatedReadTime} 分钟 · ${chapter.description}`}
                        </p>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
              {renderReviewActions()}
              <div className="flex justify-end">
                <p className="text-sm text-gray-500">审核结果将以邮件通知</p>
              </div>
            </>
          )}

        {status === "PENDING_REVIEW" &&
          currentReviewStage === "CHAPTER_REVIEW" &&
          generation?.pendingReview && (
            <>
              {/* Resume warning */}
              {generation!.pendingReview?.action === "APPROVE" && (
                <div className="p-3 bg-orange-50 border border-orange-200 rounded-lg flex items-center gap-3">
                  <div className="flex-1">
                    <p className="text-sm text-orange-700">
                      该审核已通过，但流程可能未继续
                    </p>
                  </div>
                  <Button
                    data-testid="force-resume-btn"
                    variant="primary"
                    size="sm"
                    onClick={handleForceResume}
                    disabled={generation!.isCourseGenerating}
                  >
                    强制继续流程
                  </Button>
                </div>
              )}

              {/* Chapter review panel */}
              <ChapterReviewPanel
                chapterIndex={
                  generation!.currentChapterIndex ??
                  generation!.pendingReview?.reviewData?.chapterIndex ??
                  0
                }
                chapterTitle={
                  generation!.pendingReview?.reviewData?.chapterTitle || ""
                }
                chapterContent={
                  generation!.pendingReview?.reviewData?.chapterContent
                }
                sections={
                  (generation!.currentChapterSections ||
                    generation!.pendingReview?.reviewData?.sections ||
                    []) as Section[]
                }
                totalChapters={generation!.totalChapterCount ?? 0}
                onApprove={(comment) => handleReview("approve")}
                onRegenerateChapter={(feedback) => {
                  setReviewComment(feedback);
                  handleReview("revise");
                }}
                onRegenerateSection={handleRegenerateSection}
                isProcessing={actionLoading}
                reviewAction={generation!.pendingReview?.action}
              />

              <div className="flex justify-end">
                <p className="text-sm text-gray-500">审核结果将以邮件通知</p>
              </div>
            </>
          )}

        {status === "PENDING_REVIEW" &&
          currentReviewStage === "EXERCISE_REVIEW" &&
          generation?.pendingReview && (
            <>
              <Card data-testid="exercise-review-card">
                <CardHeader>
                  <CardTitle>
                    {stageLabels[currentReviewStage || ""] || "审核内容"}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  {generation!.pendingReview?.action === "APPROVE" && (
                    <div className="p-3 bg-orange-50 border border-orange-200 rounded-lg">
                      <p className="text-sm text-orange-700 mb-2">
                        该审核已通过，但流程可能未继续
                      </p>
                      <Button
                        data-testid="force-resume-btn"
                        variant="primary"
                        size="sm"
                        onClick={handleForceResume}
                        disabled={generation!.isCourseGenerating}
                      >
                        强制继续流程
                      </Button>
                    </div>
                  )}
                  <div className="text-sm text-gray-600 bg-gray-50 rounded-lg p-4">
                    该阶段内容需要前往{" "}
                    <Link
                      href={`/admin/reviews/${generation!.pendingReview?.id}`}
                      className="text-blue-600 hover:underline"
                    >
                      审核管理页面
                    </Link>{" "}
                    查看详情并操作。
                  </div>
                </CardContent>
              </Card>
              {renderReviewActions()}
            </>
          )}
      </div>
    );
  }

  function renderReviewActions() {
    const review = generation?.pendingReview;
    if (
      !review ||
      review.action ||
      review.stage !== generation?.currentReviewStage
    )
      return null;

    return (
      <div className="flex flex-col gap-3 p-0">
        <Textarea
          data-testid="review-comment-input"
          value={reviewComment}
          onChange={(e) => setReviewComment(e.target.value)}
          placeholder="审核意见（重新生成时必填）"
          rows={3}
        />
        <div className="flex gap-3 w-full">
          <Button
            data-testid="approve-btn"
            variant="success"
            className="flex-1"
            onClick={() => handleReview("approve")}
            disabled={actionLoading || generation.isCourseGenerating}
          >
            {actionLoading ? "处理中..." : "通过"}
          </Button>
          <Button
            data-testid="reject-btn"
            variant="danger"
            className="flex-1"
            onClick={() => handleReview("reject")}
            disabled={actionLoading || generation.isCourseGenerating}
          >
            {actionLoading ? "处理中..." : "拒绝"}
          </Button>
        </div>
        <div className="flex gap-3 w-full">
          <select
            data-testid="restart-from-select"
            value={restartFrom}
            onChange={(e) => setRestartFrom(e.target.value)}
            disabled={actionLoading || generation.isCourseGenerating}
            className="flex-1 px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 text-sm disabled:bg-gray-100"
          >
            {restartOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <Button
            data-testid="revise-btn"
            variant="primary"
            className="flex-1"
            onClick={() => handleReview("revise")}
            disabled={actionLoading || generation.isCourseGenerating}
          >
            {actionLoading ? "处理中..." : "重新生成"}
          </Button>
        </div>
      </div>
    );
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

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
        }>${code}</code></pre>`,
      );
      return placeholder;
    },
  );

  let html = withoutCodeBlocks
    // Headers
    .replace(
      /^### (.*$)/gim,
      '<h3 class="text-lg font-semibold mt-4 mb-2">$1</h3>',
    )
    .replace(
      /^## (.*$)/gim,
      '<h2 class="text-xl font-semibold mt-6 mb-3">$1</h2>',
    )
    .replace(/^# (.*$)/gim, '<h1 class="text-2xl font-bold mt-8 mb-4">$1</h1>')
    // Bold
    .replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>")
    // Inline code
    .replace(
      /`([^`]+)`/g,
      '<code class="bg-gray-200 px-1.5 py-0.5 rounded text-sm">$1</code>',
    )
    // Lists
    .replace(/^\* (.*$)/gim, '<li class="ml-4">$1</li>')
    .replace(/(<li.*<\/li>\n?)+/g, '<ul class="list-disc my-2">$&</ul>')
    // Paragraphs
    .replace(/\n/gim, "<br />");

  // Restore code blocks
  codeBlocks.forEach((block, i) => {
    html = html.replace(`__CODE_BLOCK_PLACEHOLDER_${i}__`, block);
  });

  return html;
}

interface WritingSectionsPanelProps {
  chapterIndex: number;
  chapterTitle: string;
  sections: Section[];
  totalChapters: number;
}

const sectionStatusLabels: Record<string, { label: string; variant: "green" | "yellow" | "blue" | "gray" }> = {
  PENDING: { label: "待生成", variant: "gray" },
  OUTLINED: { label: "已生成大纲", variant: "blue" },
  EXPANDING: { label: "生成中", variant: "yellow" },
  COMPLETED: { label: "已完成", variant: "green" },
};

function WritingSectionsPanel({
  chapterIndex,
  chapterTitle,
  sections,
  totalChapters,
}: WritingSectionsPanelProps) {
  const completedCount = sections.filter((s) => s.status === "COMPLETED").length;
  const progress = sections.length > 0 ? (completedCount / sections.length) * 100 : 0;

  return (
    <div className="space-y-4">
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
          <div className="w-full bg-gray-100 rounded-full h-1.5">
            <div
              className="bg-blue-500 h-1.5 rounded-full transition-all duration-300"
              style={{ width: `${progress}%` }}
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>小节内容</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {sections.map((section) => (
            <WritingSectionItem key={section.id} section={section} />
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

function WritingSectionItem({ section }: { section: Section }) {
  const [expanded, setExpanded] = useState(false);
  const status = sectionStatusLabels[section.status] || { label: section.status, variant: "gray" as const };
  const isCompleted = section.status === "COMPLETED";

  return (
    <div className="border border-gray-200 rounded-lg overflow-hidden bg-white">
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={`section-content-${section.id}`}
        className="w-full px-4 py-3 flex items-center gap-3 hover:bg-gray-50 transition-colors text-left"
        onClick={() => setExpanded(!expanded)}
      >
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
        <span className="flex-1 font-medium text-gray-900 text-sm">{section.title}</span>
        <Badge variant={status.variant} className="shrink-0 text-xs">
          {status.label}
        </Badge>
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

      {expanded && (
        <div id={`section-content-${section.id}`} className="border-t border-gray-100 px-4 py-4 space-y-4">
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

          {isCompleted && section.content ? (
            <div>
              <h5 className="text-xs font-medium text-gray-500 uppercase tracking-wide mb-2">
                内容预览
              </h5>
              <div className="text-sm text-gray-700 bg-gray-50 rounded-lg p-4 max-h-48 overflow-y-auto">
                <div dangerouslySetInnerHTML={{ __html: renderMarkdown(section.content) }} />
              </div>
            </div>
          ) : (
            <div className="text-sm text-gray-400 italic py-2">
              内容 {section.status === "EXPANDING" ? "生成中..." : "尚未生成"}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
