"use client";

import { useState, useEffect } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  Card,
  CardHeader,
  CardTitle,
  CardContent,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { ChevronDown, ChevronUp, ArrowLeft } from "lucide-react";
import { cn } from "@/lib/utils";

interface Section {
  id: string;
  title: string;
  keyPoints: string[];
  targetLength: number;
  content: string | null;
  order: number;
}

interface ChapterData {
  chapter: {
    id: string;
    title: string;
    description: string | null;
    difficulty: string;
    estimatedTime: number;
    order: number;
  };
  course: {
    id: string;
    title: string;
    slug: string;
  };
  sections: Section[];
}

export default function ChapterDetailPage() {
  const params = useParams();
  const [data, setData] = useState<ChapterData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedSections, setExpandedSections] = useState<Set<string>>(new Set());

  useEffect(() => {
    const fetchChapter = async () => {
      try {
        const res = await fetch(`/api/chapters/${params.id}`);
        if (!res.ok) {
          if (res.status === 404) {
            setError("章节不存在");
          } else {
            setError("加载失败");
          }
          return;
        }
        const result = await res.json();
        setData(result);
      } catch {
        setError("网络错误");
      } finally {
        setLoading(false);
      }
    };

    fetchChapter();
  }, [params.id]);

  const toggleSection = (sectionId: string) => {
    setExpandedSections(prev => {
      const next = new Set(prev);
      if (next.has(sectionId)) {
        next.delete(sectionId);
      } else {
        next.add(sectionId);
      }
      return next;
    });
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 p-6">
        <div className="max-w-4xl mx-auto">
          <Skeleton className="h-6 w-32 mb-4" />
          <Skeleton className="h-8 w-64 mb-2" />
          <Skeleton className="h-6 w-full mb-8" />
          <div className="space-y-4">
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center">
          <h1 className="text-4xl font-bold text-gray-900 mb-4">404</h1>
          <p className="text-gray-600 mb-4">{error}</p>
          <Link href="/" className="text-blue-600 hover:underline">
            返回首页
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="max-w-4xl mx-auto p-6">
        {/* Header */}
        <div className="mb-8">
          <Link
            href={`/tutorials/${data?.course.id}`}
            className="inline-flex items-center text-gray-600 hover:text-gray-900 mb-4"
          >
            <ArrowLeft className="w-4 h-4 mr-1" />
            返回 {data?.course.title}
          </Link>
          <h1 className="text-3xl font-bold text-gray-900 mb-2">
            {data?.chapter.title}
          </h1>
          {data?.chapter.description && (
            <p className="text-gray-600 mb-2">{data.chapter.description}</p>
          )}
          <div className="flex items-center gap-3 mt-2">
            <Badge variant="outline">{data?.chapter.difficulty}</Badge>
            <span className="text-sm text-gray-500">
              约 {data?.chapter.estimatedTime} 分钟
            </span>
          </div>
        </div>

        {/* Sections List */}
        <div className="space-y-4">
          {data?.sections.map(section => (
            <Card key={section.id}>
              <CardHeader
                className="cursor-pointer hover:bg-gray-50"
                onClick={() => toggleSection(section.id)}
              >
                <div className="flex items-start justify-between">
                  <div className="flex-1">
                    <CardTitle className="text-lg">
                      {section.order}. {section.title}
                    </CardTitle>
                    {/* Key Points */}
                    {section.keyPoints.length > 0 && (
                      <ul className="mt-2 space-y-1">
                        {section.keyPoints.map((point, idx) => (
                          <li key={idx} className="text-sm text-gray-600 flex items-start">
                            <span className="text-blue-500 mr-2">•</span>
                            {point}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <button className="p-2 hover:bg-gray-100 rounded">
                    {expandedSections.has(section.id) ? (
                      <ChevronUp className="w-5 h-5" />
                    ) : (
                      <ChevronDown className="w-5 h-5" />
                    )}
                  </button>
                </div>
              </CardHeader>

              {expandedSections.has(section.id) && section.content && (
                <CardContent className="border-t">
                  <div
                    className={cn(
                      "prose prose-sm max-w-none",
                      "[&_pre]:bg-gray-100 [&_pre]:p-4 [&_pre]:rounded-lg [&_pre]:overflow-x-auto",
                      "[&_code]:bg-gray-100 [&_code]:px-1 [&_code]:py-0.5 [&_code]:rounded [&_code]:text-sm"
                    )}
                    dangerouslySetInnerHTML={{ __html: section.content }}
                  />
                </CardContent>
              )}
            </Card>
          ))}
        </div>
      </div>
    </div>
  );
}
