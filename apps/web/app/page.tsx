"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

interface Generation {
  id: string;
  topic: string;
  targetAudience: string;
  status: string;
  createdAt: string;
  courseId: string | null;
  chapterCount: number;
  currentReviewStage?: string;
  readyChapterCount?: number;
  totalChapterCount?: number;
  isCourseGenerating?: boolean;
}

const stageLabels: Record<string, string> = {
  REQUIREMENT_CLARIFICATION: "需求澄清",
  RESEARCH_REVIEW: "搜索结果审核",
  OUTLINE_REVIEW: "大纲审核",
  CHAPTER_REVIEW: "章节内容审核",
  EXERCISE_REVIEW: "练习题审核",
};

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

const statusToBadgeVariant: Record<
  string,
  "blue" | "green" | "yellow" | "red" | "purple" | "pink" | "amber" | "indigo" | "gray"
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

export default function Home() {
  const [generations, setGenerations] = useState<Generation[]>([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<{
    message: string;
    type: "success" | "error";
  } | null>(null);
  const [workerStatus, setWorkerStatus] = useState<{
    healthy: boolean;
    workers: number;
    loading: boolean;
  }>({ healthy: false, workers: 0, loading: true });

  const showToast = (message: string, type: "success" | "error") => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3000);
  };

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

  const handleDelete = async (id: string) => {
    if (!confirm("确定要删除这个失败的任务吗？")) return;

    try {
      const res = await fetch(`/api/generations/${id}`, {
        method: "DELETE",
      });

      if (res.ok) {
        showToast("删除成功", "success");
        fetchGenerations();
      } else {
        const data = await res.json();
        showToast(data.error || "删除失败", "error");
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
            <Link
              href="/generations/new"
              data-testid="create-course-link"
              className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors text-sm"
            >
              创建新课程
            </Link>
            <Link
              href="/admin"
              data-testid="admin-link"
              className="px-4 py-2 bg-gray-800 text-white rounded-lg hover:bg-gray-900 transition-colors text-sm"
            >
              管理后台
            </Link>
            {/* Worker Status Indicator */}
            <div data-testid="worker-status" className="flex items-center gap-2 px-3 py-1.5 rounded-lg border bg-white">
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

        {/* Generations List */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>生成任务列表</CardTitle>
            <div className="flex items-center gap-3">
              <Button data-testid="refresh-btn" variant="outline" size="sm" onClick={fetchGenerations}>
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
                      data-testid="generation-item"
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
                        <Link href={`/generations/${gen.id}`}>
                          <Button variant="outline" size="sm">
                            查看
                          </Button>
                        </Link>
                        {gen.status === "FAILED" && (
                          <Button
                            data-testid="delete-btn"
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
    </div>
  );
}
