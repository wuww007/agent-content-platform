"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge, BadgeProps } from "@/components/ui/badge";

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
  REQUIREMENT_CLARIFICATION: "需求澄清",
  RESEARCH_REVIEW: "搜索结果审核",
  OUTLINE_REVIEW: "大纲审核",
  CHAPTER_REVIEW: "章节内容审核",
  EXERCISE_REVIEW: "练习题审核",
};

const stageBadgeVariants: Record<string, BadgeProps["variant"]> = {
  REQUIREMENT_CLARIFICATION: "yellow",
  RESEARCH_REVIEW: "purple",
  OUTLINE_REVIEW: "blue",
  CHAPTER_REVIEW: "green",
  EXERCISE_REVIEW: "amber",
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

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        fetchReviews();
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [fetchReviews]);

  const getReviewSummary = (review: Review) => {
    const { stage, reviewData } = review;

    switch (stage) {
      case "REQUIREMENT_CLARIFICATION":
        return "需求澄清待处理";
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
            <Button
              key={type}
              data-testid={
                type === "pending"
                  ? "filter-pending-btn"
                  : type === "completed"
                  ? "filter-completed-btn"
                  : "filter-all-btn"
              }
              variant={filter === type ? "primary" : "secondary"}
              size="sm"
              onClick={() => setFilter(type)}
            >
              {type === "pending"
                ? "待审核"
                : type === "completed"
                ? "已完成"
                : "全部"}
            </Button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="text-center py-12 text-gray-500">加载中...</div>
      ) : reviews.length === 0 ? (
        <Card className="text-center py-12 text-gray-500">
          暂无审核任务
        </Card>
      ) : (
        <div className="space-y-4">
          {reviews.map((review) => (
            <Link key={review.id} href={`/admin/reviews/${review.id}`}>
              <Card
                data-testid={`review-item-${review.id}`}
                className="hover:shadow-md transition-shadow cursor-pointer"
              >
                <div className="flex justify-between items-start">
                  <div className="flex-1">
                    <div className="flex items-center gap-3 mb-2">
                      <Badge
                        variant={
                          stageBadgeVariants[review.stage] || "gray"
                        }
                      >
                        {stageLabels[review.stage] || review.stage}
                      </Badge>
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
                    <p className="text-gray-500 text-sm">
                      {getReviewSummary(review)}
                    </p>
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
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
