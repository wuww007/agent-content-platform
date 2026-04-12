"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";

interface ReviewData {
  searchResults?: { isOfficial?: boolean }[];
  officialCount?: number;
  chapterCount?: number;
  chapterTitle?: string;
}

interface Review {
  id: string;
  stage: string;
  reviewData: ReviewData;
  createdAt: string;
  generation: {
    id: string;
    topic: string;
    targetAudience: string;
    status: string;
  };
}

const stageLabels: Record<string, string> = {
  RESEARCH_REVIEW: "搜索结果审核",
  OUTLINE_REVIEW: "大纲审核",
  CHAPTER_REVIEW: "章节内容审核",
  EXERCISE_REVIEW: "练习题审核",
};

const stageColors: Record<string, string> = {
  RESEARCH_REVIEW: "bg-purple-100 text-purple-800",
  OUTLINE_REVIEW: "bg-blue-100 text-blue-800",
  CHAPTER_REVIEW: "bg-green-100 text-green-800",
  EXERCISE_REVIEW: "bg-orange-100 text-orange-800",
};

export default function ReviewsPage() {
  const [reviews, setReviews] = useState<Review[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<"all" | "pending" | "completed">("pending");

  const fetchReviews = useCallback(async () => {
    try {
      const res = await fetch(`/api/admin/reviews?status=${filter}`);
      const data = await res.json();
      setReviews(data.reviews || []);
    } catch (_error) {
      console.error("Failed to fetch reviews:", _error);
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    fetchReviews();
  }, [fetchReviews]);

  const getReviewSummary = (review: Review) => {
    const { stage, reviewData } = review;

    switch (stage) {
      case "RESEARCH_REVIEW":
        return `搜索结果: ${reviewData?.searchResults?.length || 0} 条 (官方: ${reviewData?.officialCount || 0})`;
      case "OUTLINE_REVIEW":
        return `章节大纲: ${reviewData?.chapterCount || 0} 章`;
      case "CHAPTER_REVIEW":
        return `章节: ${reviewData?.chapterTitle || "Unknown"}`;
      case "EXERCISE_REVIEW":
        return `练习题待审核`;
      default:
        return "未知类型";
    }
  };

  return (
    <div className="p-8">
      <div className="flex justify-between items-center mb-6">
        <h1 className="text-2xl font-bold text-gray-900">审核管理</h1>
        <div className="flex gap-2">
          {(["pending", "completed", "all"] as const).map((type) => (
            <button
              key={type}
              onClick={() => setFilter(type)}
              className={`px-4 py-2 rounded-lg transition-colors ${
                filter === type
                  ? "bg-blue-600 text-white"
                  : "bg-white border text-gray-700 hover:bg-gray-50"
              }`}
            >
              {type === "pending"
                ? "待审核"
                : type === "completed"
                ? "已完成"
                : "全部"}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="text-center py-12 text-gray-500">加载中...</div>
      ) : reviews.length === 0 ? (
        <div className="text-center py-12 text-gray-500 bg-white rounded-lg border">
          暂无审核任务
        </div>
      ) : (
        <div className="space-y-4">
          {reviews.map((review) => (
            <Link
              key={review.id}
              href={`/admin/reviews/${review.id}`}
              className="block bg-white rounded-lg border p-6 hover:shadow-md transition-shadow"
            >
              <div className="flex justify-between items-start">
                <div className="flex-1">
                  <div className="flex items-center gap-3 mb-2">
                    <span
                      className={`px-2.5 py-1 rounded-full text-xs font-medium ${
                        stageColors[review.stage] || "bg-gray-100 text-gray-800"
                      }`}
                    >
                      {stageLabels[review.stage] || review.stage}
                    </span>
                    <span className="text-gray-500 text-sm">
                      {new Date(review.createdAt).toLocaleString("zh-CN")}
                    </span>
                  </div>
                  <h3 className="text-lg font-semibold text-gray-900 mb-1">
                    {review.generation.topic}
                  </h3>
                  <p className="text-gray-600 text-sm mb-2">
                    目标受众: {review.generation.targetAudience}
                  </p>
                  <p className="text-gray-500 text-sm">{getReviewSummary(review)}</p>
                </div>
                <div className="text-gray-400">
                  <svg
                    className="w-6 h-6"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M9 5l7 7-7 7"
                    />
                  </svg>
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
