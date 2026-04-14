"use client";

import { useState, useEffect, useCallback } from "react";
import { Card, CardHeader, CardTitle, CardContent, CardFooter } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Stepper } from "@/components/ui/stepper";

function getCurrentStepIndex(status: string, currentReviewStage?: string): number {
  if (status === "RESEARCHING" || currentReviewStage === "RESEARCH_REVIEW") return 2;
  if (status === "PLANNING" || currentReviewStage === "OUTLINE_REVIEW") return 3;
  if (status === "WRITING" || currentReviewStage === "CHAPTER_REVIEW") return 4;
  if (status === "VALIDATING" || status === "GENERATING_EXERCISES") return 5;
  if (status === "PENDING_REVIEW" && currentReviewStage === "EXERCISE_REVIEW") return 6;
  if (status === "APPROVED" || status === "REJECTED") return 7;
  if (currentReviewStage === "REQUIREMENT_CLARIFICATION") return 1;
  // Any other PENDING_REVIEW state maps to the review step closest to its stage
  if (status === "PENDING_REVIEW") {
    if (currentReviewStage === "RESEARCH_REVIEW") return 2;
    if (currentReviewStage === "OUTLINE_REVIEW") return 3;
    if (currentReviewStage === "CHAPTER_REVIEW") return 4;
    return 6; // default to 审核 for unknown review stages
  }
  return 0;
}

interface Generation {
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
}

interface Chapter {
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

interface ReviewData {
  searchResults?: SearchResult[];
  totalFound?: number;
  selectedCount?: number;
  officialCount?: number;
}

interface ClarificationQuestion {
  id: string;
  text: string;
  type: 'single_choice' | 'multiple_choice' | 'text';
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

interface GenerationDetail extends Generation {
  chapters: Chapter[];
  skillDescription?: string;
  pendingReview?: {
    id: string;
    stage: string;
    reviewData: ReviewData & { type?: string; schemes?: TutorialScheme[]; questions?: ClarificationQuestion[] };
    action?: string;
    comment?: string;
    reviewedBy?: string;
    reviewedAt?: string;
    createdAt: string;
  };
  clarificationQuestions?: ClarificationQuestion[];
  clarificationAnswers?: Record<string, string>;
  proposedSchemes?: TutorialScheme[];
}

const restartOptions = [
  { value: "RESEARCHING", label: "从研究开始（全新生成）" },
  { value: "PLANNING", label: "从规划开始（跳过研究）" },
  { value: "WRITING", label: "从写作开始（跳过研究、规划）" },
  { value: "VALIDATING", label: "从验证开始（仅验证和审核）" },
];

const statusMap: Record<string, { label: string; className: string }> = {
  RESEARCHING: { label: "研究中", className: "bg-blue-100 text-blue-800" },
  PLANNING: { label: "规划中", className: "bg-pink-100 text-pink-800" },
  WRITING: { label: "写作中", className: "bg-amber-100 text-amber-800" },
  VALIDATING: { label: "验证中", className: "bg-indigo-100 text-indigo-800" },
  PENDING_REVIEW: {
    label: "待审核",
    className: "bg-yellow-100 text-yellow-800",
  },
  GENERATING_EXERCISES: {
    label: "生成练习中",
    className: "bg-purple-100 text-purple-800",
  },
  APPROVED: { label: "已通过", className: "bg-green-100 text-green-800" },
  REJECTED: { label: "已拒绝", className: "bg-red-100 text-red-800" },
  FAILED: { label: "失败", className: "bg-gray-100 text-gray-800" },
};

const stageLabels: Record<string, string> = {
  REQUIREMENT_CLARIFICATION: "需求澄清",
  RESEARCH_REVIEW: "搜索结果审核",
  OUTLINE_REVIEW: "大纲审核",
  CHAPTER_REVIEW: "章节内容审核",
  EXERCISE_REVIEW: "练习题审核",
};

const chapterStatusMap: Record<string, { label: string; className: string }> = {
  MANUAL: { label: "手动", className: "bg-gray-100 text-gray-700" },
  OUTLINE: { label: "大纲阶段", className: "bg-slate-100 text-slate-700" },
  GENERATING: { label: "生成中", className: "bg-blue-100 text-blue-700" },
  VALIDATING: { label: "验证中", className: "bg-amber-100 text-amber-700" },
  READY: { label: "就绪", className: "bg-green-100 text-green-700" },
  NEEDS_REVISION: { label: "需修改", className: "bg-red-100 text-red-700" },
};

const statusToBadgeVariant: Record<string, "blue" | "green" | "yellow" | "red" | "purple" | "pink" | "amber" | "indigo" | "gray" | "slate"> = {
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

const chapterStatusToBadgeVariant: Record<string, "blue" | "green" | "yellow" | "red" | "purple" | "pink" | "amber" | "indigo" | "gray" | "slate"> = {
  MANUAL: "gray",
  OUTLINE: "slate",
  GENERATING: "blue",
  VALIDATING: "amber",
  READY: "green",
  NEEDS_REVISION: "red",
};

export default function Home() {
  const [generations, setGenerations] = useState<Generation[]>([]);
  const [loading, setLoading] = useState(true);
  const [skillDescription, setSkillDescription] = useState("");
  const [targetAudience, setTargetAudience] = useState("developers");
  const [submitting, setSubmitting] = useState(false);
  const [selectedGeneration, setSelectedGeneration] =
    useState<GenerationDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [reviewComment, setReviewComment] = useState("");
  const [restartFrom, setRestartFrom] = useState<string>("RESEARCHING");
  const [toast, setToast] = useState<{
    message: string;
    type: "success" | "error";
  } | null>(null);
  const [workerStatus, setWorkerStatus] = useState<{
    healthy: boolean;
    workers: number;
    loading: boolean;
  }>({ healthy: false, workers: 0, loading: true });
  const [clarificationAnswers, setClarificationAnswers] = useState<Record<string, string>>({});
  const [submittingClarification, setSubmittingClarification] = useState(false);
  const [selectedSchemeId, setSelectedSchemeId] = useState<string | null>(null);

  const fetchGenerations = useCallback(async () => {
    try {
      const res = await fetch("/api/generations");
      const data = await res.json();
      setGenerations(data.generations || []);
    } catch {
      showToast("加载失败", "error");
    } finally {
      setLoading(false);
    }
  }, []);

  const checkWorkerStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/health/worker");
      const data = await res.json();
      setWorkerStatus({
        healthy: res.ok,
        workers: data.workers || 0,
        loading: false,
      });
    } catch {
      setWorkerStatus({ healthy: false, workers: 0, loading: false });
    }
  }, []);

  useEffect(() => {
    fetchGenerations();
    checkWorkerStatus();
    const interval = setInterval(() => {
      fetchGenerations();
      checkWorkerStatus();
    }, 10000);
    return () => clearInterval(interval);
  }, [fetchGenerations, checkWorkerStatus]);

  const showToast = (message: string, type: "success" | "error") => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3000);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);

    try {
      const res = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ skillDescription, targetAudience }),
      });

      const data = await res.json();
      if (res.ok) {
        showToast("任务创建成功", "success");
        setSkillDescription("");
        fetchGenerations();
      } else if (res.status === 503) {
        showToast(data.error || "Worker 未运行，请联系管理员启动", "error");
      } else {
        showToast(data.error || "创建失败", "error");
      }
    } catch {
      showToast("网络错误", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const viewDetail = async (id: string) => {
    setDetailLoading(true);
    try {
      const res = await fetch(`/api/status/${id}`);
      const data = await res.json();
      setSelectedGeneration(data);
    } catch {
      showToast("加载详情失败", "error");
    } finally {
      setDetailLoading(false);
    }
  };

  const handleReview = async (action: "approve" | "reject" | "revise") => {
    if (!selectedGeneration) return;

    const review = selectedGeneration.pendingReview;
    if (!review) {
      showToast("没有待审核的内容", "error");
      return;
    }

    // 使用新的多阶段审核接口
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

    try {
      const res = await fetch(
        `/api/review/${selectedGeneration.id}/submit-review`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
      );

      if (res.ok) {
        showToast(
          action === "revise" ? "重新生成任务已创建" : "操作成功",
          "success",
        );
        setSelectedGeneration(null);
        setRestartFrom("RESEARCHING"); // 重置选择
        setReviewComment(""); // 清空评论
        fetchGenerations();
      } else if (res.status === 409) {
        // 任务正在处理中，无法重新生成
        const data = await res.json();
        showToast(data.error || "任务正在处理中，请稍后再试", "error");
      } else {
        const data = await res.json();
        showToast(data.error || "操作失败", "error");
      }
    } catch {
      showToast("网络错误", "error");
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm("确定要删除这个失败的任务吗？")) return;

    try {
      const res = await fetch(`/api/generations/${id}`, {
        method: "DELETE",
      });

      if (res.ok) {
        showToast("删除成功", "success");
        setSelectedGeneration(null);
        fetchGenerations();
      } else {
        const data = await res.json();
        showToast(data.error || "删除失败", "error");
      }
    } catch {
      showToast("网络错误", "error");
    }
  };

  const handleRetry = async (id: string) => {
    if (
      !confirm(
        `确定要从 "${restartOptions.find((o) => o.value === restartFrom)?.label}" 开始重试吗？`,
      )
    )
      return;

    try {
      const res = await fetch(`/api/retry/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ restartFrom }),
      });

      const data = await res.json();
      if (res.ok) {
        showToast(data.message || "重试成功", "success");
        setSelectedGeneration(null);
        setRestartFrom("RESEARCHING");
        fetchGenerations();
      } else if (res.status === 409) {
        showToast(data.error || "任务正在处理中，请稍后再试", "error");
      } else {
        showToast(data.error || "重试失败", "error");
      }
    } catch {
      showToast("网络错误", "error");
    }
  };

  const handleClarificationSubmit = async () => {
    if (!selectedGeneration) return;

    // 检查是否所有问题都已回答
    const questions = selectedGeneration.clarificationQuestions || [];
    const unanswered = questions.filter((q) => !clarificationAnswers[q.id]);
    if (unanswered.length > 0) {
      showToast("请回答所有问题", "error");
      return;
    }

    setSubmittingClarification(true);
    try {
      const res = await fetch(
        `/api/generations/${selectedGeneration.id}/clarification`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ answers: clarificationAnswers }),
        },
      );

      const data = await res.json();
      if (res.ok) {
        showToast("回答已提交", "success");
        setSelectedGeneration(null);
        setClarificationAnswers({});
        fetchGenerations();
      } else {
        showToast(data.error || "提交失败", "error");
      }
    } catch {
      showToast("网络错误", "error");
    } finally {
      setSubmittingClarification(false);
    }
  };

  const handleClarificationSkip = async () => {
    if (!selectedGeneration) return;
    if (!confirm("确定要跳过需求澄清吗？AI 将基于现有信息继续生成。")) return;

    setSubmittingClarification(true);
    try {
      const res = await fetch(
        `/api/generations/${selectedGeneration.id}/clarification`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ skip: true }),
        },
      );

      const data = await res.json();
      if (res.ok) {
        showToast("已跳过澄清", "success");
        setSelectedGeneration(null);
        fetchGenerations();
      } else {
        showToast(data.error || "操作失败", "error");
      }
    } catch {
      showToast("网络错误", "error");
    } finally {
      setSubmittingClarification(false);
    }
  };

  const handleSchemeSelect = async () => {
    if (!selectedGeneration || !selectedSchemeId) return;

    setSubmittingClarification(true);
    try {
      const res = await fetch(
        `/api/generations/${selectedGeneration.id}/clarification/select`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ schemeId: selectedSchemeId }),
        },
      );

      const data = await res.json();
      if (res.ok) {
        showToast("方案已选择", "success");
        setSelectedGeneration(null);
        setSelectedSchemeId(null);
        fetchGenerations();
      } else {
        showToast(data.error || "选择失败", "error");
      }
    } catch {
      showToast("网络错误", "error");
    } finally {
      setSubmittingClarification(false);
    }
  };

  const handleSchemeRegenerate = async () => {
    if (!selectedGeneration) return;
    if (!confirm("确定要重新生成方案吗？当前方案将被丢弃。")) return;

    setSubmittingClarification(true);
    try {
      const res = await fetch(
        `/api/generations/${selectedGeneration.id}/clarification/regenerate`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
        },
      );

      const data = await res.json();
      if (res.ok) {
        showToast("正在重新生成方案...", "success");
        // 刷新详情
        viewDetail(selectedGeneration.id);
      } else {
        showToast(data.error || "重新生成失败", "error");
      }
    } catch {
      showToast("网络错误", "error");
    } finally {
      setSubmittingClarification(false);
    }
  };

  const handleForceResume = async (reviewId: string) => {
    if (!confirm("确定要强制继续流程吗？这会重新触发工作流执行。")) return;

    try {
      const res = await fetch(`/api/admin/reviews/${reviewId}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "FORCE_RESUME" }),
      });

      const data = await res.json();
      if (res.ok) {
        showToast(data.message || "已触发流程继续", "success");
        setSelectedGeneration(null);
        fetchGenerations();
      } else {
        showToast(data.error || "操作失败", "error");
      }
    } catch {
      showToast("网络错误", "error");
    }
  };

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="max-w-5xl mx-auto p-6">
        {/* Toast */}
        {toast && (
          <div
            className={`fixed bottom-4 right-4 px-6 py-3 rounded-lg text-white z-50 transition-opacity ${
              toast.type === "success" ? "bg-green-500" : "bg-red-500"
            }`}
          >
            {toast.message}
          </div>
        )}

        {/* Header */}
        <div className="mb-8 flex justify-between items-start">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">
              AI 课程生成平台
            </h1>
            <p className="text-gray-600 mt-1">创建和管理 AI 生成的课程内容</p>
          </div>
          <div className="flex items-center gap-3">
            <a
              href="/admin"
              className="px-4 py-2 bg-gray-800 text-white rounded-lg hover:bg-gray-900 transition-colors text-sm"
            >
              管理后台
            </a>
            {/* Worker Status Indicator */}
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg border">
              {workerStatus.loading ? (
                <>
                  <div className="w-2 h-2 rounded-full bg-gray-400 animate-pulse" />
                  <span className="text-sm text-gray-600">检查中...</span>
                </>
              ) : workerStatus.healthy ? (
                <>
                  <div className="w-2 h-2 rounded-full bg-green-500" />
                  <span className="text-sm text-green-700">
                    Worker 运行中 ({workerStatus.workers}个)
                  </span>
                </>
              ) : (
                <>
                  <div className="w-2 h-2 rounded-full bg-red-500" />
                  <span className="text-sm text-red-700">Worker 未运行</span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Create Form */}
        <Card className="mb-6">
          <CardHeader>
            <CardTitle>创建新课程</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  技能描述 / 岗位描述
                </label>
                <textarea
                  value={skillDescription}
                  onChange={(e) => setSkillDescription(e.target.value)}
                  placeholder="描述你想学习的技能或岗位需求，例如：需要掌握React前端开发，能够独立开发电商后台管理系统"
                  className="w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                  rows={4}
                  required
                />
                <p className="text-xs text-gray-500 mt-1">
                  AI 将根据描述自动生成课程主题
                </p>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  目标受众
                </label>
                <input
                  type="text"
                  value={targetAudience}
                  onChange={(e) => setTargetAudience(e.target.value)}
                  placeholder="例如：前端初学者"
                  className="w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <Button
                type="submit"
                variant="primary"
                disabled={submitting || !workerStatus.healthy}
                title={!workerStatus.healthy ? "Worker 未运行，无法创建任务" : ""}
              >
                {submitting
                  ? "创建中..."
                  : !workerStatus.healthy
                    ? "Worker 未运行"
                    : "开始生成"}
              </Button>
            </form>
          </CardContent>
        </Card>

        {/* Generations List */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>生成任务列表</CardTitle>
            <div className="flex items-center gap-3">
              <Button
                variant="outline"
                size="sm"
                onClick={fetchGenerations}
              >
                刷新
              </Button>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {loading ? (
              <div className="p-12 text-center text-gray-500">加载中...</div>
            ) : generations.length === 0 ? (
              <div className="p-12 text-center text-gray-500">暂无任务</div>
            ) : (
              <div className="divide-y">
                {generations.map((gen) => {
                  const status = statusMap[gen.status] || {
                    label: gen.status,
                    className: "bg-gray-100 text-gray-800",
                  };
                  const stageLabel = gen.currentReviewStage
                    ? stageLabels[gen.currentReviewStage]
                    : null;
                  const hasProgress =
                    (gen.totalChapterCount ?? 0) > 0 &&
                    (gen.readyChapterCount ?? 0) < (gen.totalChapterCount ?? 0);
                  return (
                    <div
                      key={gen.id}
                      className="p-4 hover:bg-gray-50 flex items-center justify-between"
                    >
                      <div>
                        <h3 className="font-medium text-gray-900">{gen.topic}</h3>
                        <p className="text-sm text-gray-500 mt-0.5">
                          {new Date(gen.createdAt).toLocaleString("zh-CN")} ·{" "}
                          {gen.chapterCount} 个章节
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <div className="flex flex-col items-end gap-1">
                          <Badge variant={statusToBadgeVariant[gen.status] || "gray"}>
                            {stageLabel ? stageLabel : status.label}
                          </Badge>
                          {gen.isCourseGenerating && (
                            <span className="text-xs text-amber-600 font-medium">
                              课程生成中
                            </span>
                          )}
                          {hasProgress && !gen.isCourseGenerating && (
                            <span className="text-xs text-gray-500">
                              生成中 ({gen.readyChapterCount}/{gen.totalChapterCount} 章节)
                            </span>
                          )}
                        </div>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => viewDetail(gen.id)}
                        >
                          查看
                        </Button>
                        {gen.status === "FAILED" && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleDelete(gen.id)}
                            disabled={gen.isCourseGenerating}
                            className="text-red-600 hover:text-red-800 hover:bg-red-50"
                          >
                            删除
                          </Button>
                        )}
                      </div>
                    </div>
                );
              })}
            </div>
          )}
          </CardContent>
        </Card>
      </div>

      {/* Detail Modal */}
      {selectedGeneration && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-40 p-4">
          <div className="bg-white rounded-lg max-w-2xl w-full max-h-[90vh] overflow-hidden flex flex-col">
            {/* Modal Header */}
            <div className="p-4 border-b flex items-center justify-between shrink-0">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setSelectedGeneration(null)}
              >
                ← 返回
              </Button>
              <h2 className="text-lg font-semibold truncate px-4">
                {selectedGeneration.topic}
              </h2>
              <Badge variant={statusToBadgeVariant[selectedGeneration.status] || "gray"}>
                {selectedGeneration.currentReviewStage
                  ? stageLabels[selectedGeneration.currentReviewStage]
                  : statusMap[selectedGeneration.status]?.label}
              </Badge>
            </div>

            {/* Stepper */}
            <div className="px-4 py-3 border-b shrink-0">
              <Stepper
                steps={["创建", "澄清", "研究", "规划", "写作", "验证", "审核", "完成"]}
                currentStep={getCurrentStepIndex(
                  selectedGeneration.status,
                  selectedGeneration.currentReviewStage,
                )}
              />
            </div>

            <div className="p-6 overflow-y-auto flex-1">
              {detailLoading ? (
                <div className="text-center py-8">加载中...</div>
              ) : (
                <div className="space-y-6">
                  {selectedGeneration.isCourseGenerating && (
                    <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg flex items-center gap-2">
                      <div className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                      <span className="text-sm text-amber-800">
                        课程正在生成中，请等待完成后再进行操作
                      </span>
                    </div>
                  )}

                  {/* Generation Info Card */}
                  <Card>
                    <CardContent className="space-y-3 pt-6">
                      <div className="flex items-center gap-2">
                        <span className="w-20 text-gray-500">状态</span>
                        <Badge variant={statusToBadgeVariant[selectedGeneration.status] || "gray"}>
                          {selectedGeneration.currentReviewStage
                            ? stageLabels[selectedGeneration.currentReviewStage]
                            : statusMap[selectedGeneration.status]?.label}
                        </Badge>
                        {selectedGeneration.courseStatus && (
                          <Badge
                            variant={chapterStatusToBadgeVariant[selectedGeneration.courseStatus] || "gray"}
                          >
                            课程:
                            {chapterStatusMap[selectedGeneration.courseStatus]
                              ?.label || selectedGeneration.courseStatus}
                          </Badge>
                        )}
                      </div>
                      <div className="flex">
                        <span className="w-20 text-gray-500">主题</span>
                        <span className="text-gray-900">
                          {selectedGeneration.topic}
                        </span>
                      </div>
                      <div className="flex">
                        <span className="w-20 text-gray-500 shrink-0">
                          技能描述
                        </span>
                        <span className="text-gray-900 text-sm">
                          {selectedGeneration.skillDescription || "未提供"}
                        </span>
                      </div>
                      <div className="flex">
                        <span className="w-20 text-gray-500">受众</span>
                        <span className="text-gray-900">
                          {selectedGeneration.targetAudience}
                        </span>
                      </div>
                      <div className="flex">
                        <span className="w-20 text-gray-500">创建时间</span>
                        <span className="text-gray-900">
                          {new Date(selectedGeneration.createdAt).toLocaleString(
                            "zh-CN",
                          )}
                        </span>
                      </div>
                      {selectedGeneration.courseId && (
                        <div className="flex">
                          <span className="w-20 text-gray-500">课程ID</span>
                          <span className="text-gray-900 font-mono text-sm">
                            {selectedGeneration.courseId}
                          </span>
                        </div>
                      )}
                    </CardContent>
                  </Card>

                  {/* Chapter List Card */}
                  {selectedGeneration.chapters?.length > 0 && (
                    <Card>
                      <CardHeader>
                        <CardTitle>章节列表</CardTitle>
                      </CardHeader>
                      <CardContent>
                        <div className="space-y-2">
                          {selectedGeneration.chapters.map((ch) => {
                            const chStatus = chapterStatusMap[ch.aiGenerationStatus] || {
                              label: ch.aiGenerationStatus,
                              className: "bg-gray-100 text-gray-700",
                            };
                            return (
                              <div
                                key={ch.order}
                                className="bg-gray-50 rounded-lg p-3 flex items-center justify-between"
                              >
                                <div className="font-medium">
                                  {ch.order}. {ch.title}
                                </div>
                                <Badge
                                  variant={
                                    chStatus.className.includes("green")
                                      ? "green"
                                      : chStatus.className.includes("blue")
                                        ? "blue"
                                        : chStatus.className.includes("red")
                                          ? "red"
                                          : chStatus.className.includes("amber")
                                            ? "amber"
                                            : chStatus.className.includes("slate")
                                              ? "slate"
                                              : "gray"
                                  }
                                >
                                  {chStatus.label}
                                </Badge>
                              </div>
                            );
                          })}
                        </div>
                      </CardContent>
                    </Card>
                  )}

                  {/* Pending Review Content Card */}
                  {selectedGeneration.pendingReview && (
                    <Card>
                      <CardHeader>
                        <CardTitle>
                          {stageLabels[selectedGeneration.pendingReview.stage] ||
                            "审核内容"}
                        </CardTitle>
                      </CardHeader>
                      <CardContent className="space-y-4">
                        {/* 已处理但流程未继续时显示强制继续按钮 */}
                        {selectedGeneration.pendingReview.action === "APPROVE" && (
                          <div className="p-3 bg-orange-50 border border-orange-200 rounded-lg">
                            <p className="text-sm text-orange-700 mb-2">
                              该审核已通过，但流程可能未继续
                            </p>
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={() => handleForceResume(selectedGeneration.pendingReview!.id)}
                              disabled={selectedGeneration.isCourseGenerating}
                            >
                              强制继续流程
                            </Button>
                          </div>
                        )}
                        <div className="bg-white rounded-lg border p-4">
                          {selectedGeneration.pendingReview.stage ===
                            "RESEARCH_REVIEW" && (
                            <ResearchReviewContent
                              data={selectedGeneration.pendingReview.reviewData}
                            />
                          )}
                          {selectedGeneration.pendingReview.stage ===
                            "REQUIREMENT_CLARIFICATION" && (
                            <>
                              {selectedGeneration.pendingReview.reviewData.type ===
                                "schemes" &&
                              selectedGeneration.pendingReview.reviewData.schemes ?
                              (
                                <SchemeSelectionContent
                                  schemes={
                                    selectedGeneration.pendingReview.reviewData.schemes
                                  }
                                  selectedId={selectedSchemeId}
                                  onSelect={setSelectedSchemeId}
                                />
                              ) : selectedGeneration.clarificationQuestions ? (
                                <ClarificationContent
                                  questions={
                                    selectedGeneration.clarificationQuestions
                                  }
                                  answers={clarificationAnswers}
                                  onAnswerChange={(id, value) =>
                                    setClarificationAnswers((prev) => ({
                                      ...prev,
                                      [id]: value,
                                    }))
                                  }
                                />
                              ) : (
                                <div className="text-sm text-gray-500">
                                  加载中...
                                </div>
                              )}
                            </>
                          )}
                          {selectedGeneration.pendingReview.stage !==
                            "RESEARCH_REVIEW" &&
                            selectedGeneration.pendingReview.stage !==
                              "REQUIREMENT_CLARIFICATION" && (
                              <div className="text-sm text-gray-500">
                                请前往{" "}
                                <a
                                  href={`/admin/reviews/${selectedGeneration.pendingReview.id}`}
                                  className="text-blue-600 hover:underline"
                                >
                                  审核管理页面
                                </a>{" "}
                                查看详情
                              </div>
                            )}
                        </div>
                      </CardContent>
                    </Card>
                  )}

                  {/* Action Footer */}
                  {selectedGeneration.status === "PENDING_REVIEW" &&
                    selectedGeneration.currentReviewStage ===
                      "REQUIREMENT_CLARIFICATION" && (
                      <CardFooter className="flex flex-col gap-3 p-0">
                        {/* 问题回答阶段 */}
                        {selectedGeneration.pendingReview?.reviewData.type !==
                          "schemes" && (
                          <div className="flex gap-3 w-full">
                            <Button
                              variant="secondary"
                              className="flex-1"
                              onClick={handleClarificationSkip}
                              disabled={submittingClarification || selectedGeneration.isCourseGenerating}
                            >
                              {submittingClarification ? "处理中..." : "跳过"}
                            </Button>
                            <Button
                              variant="primary"
                              className="flex-1"
                              onClick={handleClarificationSubmit}
                              disabled={submittingClarification || selectedGeneration.isCourseGenerating}
                            >
                              {submittingClarification ? "提交中..." : "提交回答"}
                            </Button>
                          </div>
                        )}
                        {/* 方案选择阶段 */}
                        {selectedGeneration.pendingReview?.reviewData.type ===
                          "schemes" && (
                          <div className="flex gap-3 w-full">
                            <Button
                              variant="secondary"
                              className="flex-1"
                              onClick={handleSchemeRegenerate}
                              disabled={submittingClarification || selectedGeneration.isCourseGenerating}
                            >
                              {submittingClarification
                                ? "处理中..."
                                : "重新生成"}
                            </Button>
                            <Button
                              variant="primary"
                              className="flex-1"
                              onClick={handleSchemeSelect}
                              disabled={submittingClarification || !selectedSchemeId || selectedGeneration.isCourseGenerating}
                            >
                              {submittingClarification ? "选择中..." : "确认选择"}
                            </Button>
                          </div>
                        )}
                      </CardFooter>
                    )}

                  {selectedGeneration.status === "PENDING_REVIEW" &&
                    selectedGeneration.currentReviewStage !==
                      "REQUIREMENT_CLARIFICATION" && (
                      <CardFooter className="flex flex-col gap-3 p-0">
                        <textarea
                          value={reviewComment}
                          onChange={(e) => setReviewComment(e.target.value)}
                          placeholder="审核意见（可选）"
                          className="w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                          rows={3}
                        />
                        <div className="flex gap-3 w-full">
                          <Button
                            variant="success"
                            className="flex-1"
                            onClick={() => handleReview("approve")}
                            disabled={selectedGeneration.isCourseGenerating}
                          >
                            通过
                          </Button>
                          <Button
                            variant="danger"
                            className="flex-1"
                            onClick={() => handleReview("reject")}
                            disabled={selectedGeneration.isCourseGenerating}
                          >
                            拒绝
                          </Button>
                        </div>
                        <div className="flex gap-3 w-full">
                          <select
                            value={restartFrom}
                            onChange={(e) => setRestartFrom(e.target.value)}
                            disabled={selectedGeneration.isCourseGenerating}
                            className="flex-1 px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 text-sm disabled:bg-gray-100 disabled:cursor-not-allowed"
                          >
                            {restartOptions.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                          <Button
                            variant="primary"
                            className="flex-1"
                            onClick={() => handleReview("revise")}
                            disabled={selectedGeneration.isCourseGenerating}
                          >
                            重新生成
                          </Button>
                        </div>
                      </CardFooter>
                    )}

                  {selectedGeneration.status === "FAILED" && (
                    <CardFooter className="flex flex-col gap-3 p-0">
                      <div className="w-full">
                        <label className="block text-sm font-medium text-gray-700 mb-2">
                          选择重试起始步骤
                        </label>
                        <select
                          value={restartFrom}
                          onChange={(e) => setRestartFrom(e.target.value)}
                          disabled={selectedGeneration.isCourseGenerating}
                          className="w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 text-sm disabled:bg-gray-100 disabled:cursor-not-allowed"
                        >
                          {restartOptions.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <Button
                        variant="primary"
                        className="w-full"
                        onClick={() => handleRetry(selectedGeneration.id)}
                        disabled={selectedGeneration.isCourseGenerating}
                      >
                        重试任务
                      </Button>
                      <Button
                        variant="danger"
                        className="w-full"
                        onClick={() => handleDelete(selectedGeneration.id)}
                        disabled={selectedGeneration.isCourseGenerating}
                      >
                        删除任务
                      </Button>
                    </CardFooter>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ResearchReviewContent({ data }: { data: ReviewData }) {
  const searchResults = data?.searchResults || [];

  return (
    <div>
      <div className="mb-3 text-sm text-gray-500">
        共 {data?.totalFound || 0} 条搜索结果，选中 {searchResults.length}{" "}
        条高质量来源
      </div>
      <div className="space-y-3 max-h-64 overflow-y-auto">
        {searchResults.map((result: SearchResult, index: number) => (
          <div
            key={result.url || index}
            className={`p-3 rounded-lg border ${
              result.isOfficial
                ? "bg-purple-50 border-purple-200"
                : "bg-gray-50"
            }`}
          >
            <div className="flex items-center gap-2 mb-1">
              {result.isOfficial && (
                <span className="px-1.5 py-0.5 bg-purple-100 text-purple-700 text-xs rounded font-medium">
                  官方
                </span>
              )}
              <span className="text-xs text-gray-400">
                可信度: {result.domainScore}/100
              </span>
            </div>
            <h4 className="font-medium text-gray-900 text-sm">
              {result.title}
            </h4>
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
        ))}
      </div>
    </div>
  );
}

function ClarificationContent({
  questions,
  answers,
  onAnswerChange,
}: {
  questions: ClarificationQuestion[];
  answers: Record<string, string>;
  onAnswerChange: (id: string, value: string) => void;
}) {
  return (
    <div className="space-y-4">
      <p className="text-sm text-gray-600 mb-4">
        为了更准确地生成教程，请回答以下问题：
      </p>
      {questions.map((question) => (
        <div key={question.id} className="space-y-2">
          <label className="block text-sm font-medium text-gray-700">
            {question.text}
          </label>
          {question.type === "text" ? (
            <input
              type="text"
              value={answers[question.id] || ""}
              onChange={(e) => onAnswerChange(question.id, e.target.value)}
              className="w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 text-sm"
              placeholder="请输入您的回答"
            />
          ) : question.type === "single_choice" ? (
            <div className="space-y-2">
              {question.options?.map((option) => (
                <label
                  key={option.value}
                  className="flex items-center gap-2 p-2 rounded-lg hover:bg-gray-50 cursor-pointer"
                >
                  <input
                    type="radio"
                    name={question.id}
                    value={option.value}
                    checked={answers[question.id] === option.value}
                    onChange={(e) =>
                      onAnswerChange(question.id, e.target.value)
                    }
                    className="text-blue-600 focus:ring-blue-500"
                  />
                  <span className="text-sm text-gray-700">{option.label}</span>
                </label>
              ))}
            </div>
          ) : question.type === "multiple_choice" ? (
            <div className="space-y-2">
              {question.options?.map((option) => (
                <label
                  key={option.value}
                  className="flex items-center gap-2 p-2 rounded-lg hover:bg-gray-50 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    value={option.value}
                    checked={(answers[question.id] || "")
                      .split(",")
                      .includes(option.value)}
                    onChange={(e) => {
                      const current = (answers[question.id] || "")
                        .split(",")
                        .filter(Boolean);
                      if (e.target.checked) {
                        onAnswerChange(question.id, [...current, option.value].join(","));
                      } else {
                        onAnswerChange(
                          question.id,
                          current.filter((v) => v !== option.value).join(",")
                        );
                      }
                    }}
                    className="text-blue-600 focus:ring-blue-500 rounded"
                  />
                  <span className="text-sm text-gray-700">{option.label}</span>
                </label>
              ))}
            </div>
          ) : null}
        </div>
      ))}
    </div>
  );
}

function SchemeSelectionContent({
  schemes,
  selectedId,
  onSelect,
}: {
  schemes: TutorialScheme[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  return (
    <div className="space-y-4">
      <p className="text-sm text-gray-600 mb-4">
        请选择一个最符合您需求的教程方案：
      </p>
      <div className="space-y-3 max-h-96 overflow-y-auto">
        {schemes.map((scheme) => (
          <div
            key={scheme.id}
            onClick={() => onSelect(scheme.id)}
            className={`p-4 rounded-lg cursor-pointer transition-all ${
              selectedId === scheme.id
                ? "bg-blue-50 border-blue-200 border-2"
                : "bg-gray-50 border-gray-200 border hover:border-blue-300"
            }`}
          >
            <div className="flex items-start gap-3">
              <input
                type="radio"
                name="scheme"
                value={scheme.id}
                checked={selectedId === scheme.id}
                onChange={() => onSelect(scheme.id)}
                className="mt-1 text-blue-600 focus:ring-blue-500"
              />
              <div className="flex-1">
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
        ))}
      </div>
    </div>
  );
}
