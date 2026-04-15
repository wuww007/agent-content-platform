"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

export default function CreateCoursePage() {
  const router = useRouter();
  const [skillDescription, setSkillDescription] = useState("");
  const [targetAudience, setTargetAudience] = useState("developers");
  const [submitting, setSubmitting] = useState(false);
  const [workerStatus, setWorkerStatus] = useState<{
    healthy: boolean;
    workers: number;
    loading: boolean;
  }>({ healthy: false, workers: 0, loading: true });
  const [toast, setToast] = useState<{
    message: string;
    type: "success" | "error";
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/health/worker");
        const data = await res.json();
        if (!cancelled) {
          setWorkerStatus({
            healthy: res.ok,
            workers: data.workers || 0,
            loading: false,
          });
        }
      } catch {
        if (!cancelled) {
          setWorkerStatus({ healthy: false, workers: 0, loading: false });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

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
        router.push(`/generations/${data.generationId}`);
      } else if (res.status === 503) {
        showToast(data.error || "Worker 未运行，请联系管理员启动", "error");
        setSubmitting(false);
      } else {
        showToast(data.error || "创建失败", "error");
        setSubmitting(false);
      }
    } catch {
      showToast("网络错误", "error");
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="max-w-3xl mx-auto p-6">
        {/* Toast */}
        {toast && (
          <div
            data-testid="toast-message"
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
            <h1 className="text-2xl font-bold text-gray-900">创建新课程</h1>
            <p className="text-gray-600 mt-1">描述你想学习的技能或岗位需求，AI 将自动生成完整课程</p>
          </div>
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="px-4 py-2 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 transition-colors text-sm"
            >
              ← 返回首页
            </Link>
          </div>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>课程信息</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  技能描述 / 岗位描述
                </label>
                <Textarea
                  data-testid="skill-input"
                  value={skillDescription}
                  onChange={(e) => setSkillDescription(e.target.value)}
                  placeholder="例如：需要掌握 React 前端开发，能够独立开发电商后台管理系统"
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
                  data-testid="audience-input"
                  type="text"
                  value={targetAudience}
                  onChange={(e) => setTargetAudience(e.target.value)}
                  placeholder="例如：前端初学者 / 有基础的开发者"
                  className="w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <Button
                data-testid="submit-btn"
                type="submit"
                variant="primary"
                disabled={submitting || !workerStatus.healthy}
                title={!workerStatus.healthy ? "Worker 未运行，无法创建任务" : ""}
              >
                {submitting ? "创建中..." : "开始生成"}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
