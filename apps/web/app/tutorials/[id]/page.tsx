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
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { ChevronDown, ChevronUp, ArrowLeft } from "lucide-react";

interface Section {
  id: string;
  title: string;
  keyPoints: string[];
  order: number;
}

interface Chapter {
  id: string;
  title: string;
  description: string | null;
  difficulty: string;
  estimatedTime: number;
  order: number;
  sections: Section[];
}

interface TutorialData {
  course: {
    id: string;
    title: string;
    description: string | null;
    createdAt: string;
    slug: string;
  };
  chapters: Chapter[];
}

export default function TutorialDetailPage() {
  const params = useParams();
  const [data, setData] = useState<TutorialData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedChapters, setExpandedChapters] = useState<Set<string>>(new Set());

  useEffect(() => {
    const fetchTutorial = async () => {
      try {
        const res = await fetch(`/api/tutorials/${params.id}`);
        if (!res.ok) {
          if (res.status === 404) {
            setError("课程不存在");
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

    fetchTutorial();
  }, [params.id]);

  const toggleChapter = (chapterId: string) => {
    setExpandedChapters(prev => {
      const next = new Set(prev);
      if (next.has(chapterId)) {
        next.delete(chapterId);
      } else {
        next.add(chapterId);
      }
      return next;
    });
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 p-6">
        <div className="max-w-4xl mx-auto">
          <Skeleton className="h-8 w-48 mb-4" />
          <Skeleton className="h-12 w-96 mb-2" />
          <Skeleton className="h-6 w-full max-w-2xl mb-8" />
          <div className="space-y-4">
            <Skeleton className="h-32 w-full" />
            <Skeleton className="h-32 w-full" />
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
            href="/"
            className="inline-flex items-center text-gray-600 hover:text-gray-900 mb-4"
          >
            <ArrowLeft className="w-4 h-4 mr-1" />
            返回任务列表
          </Link>
          <h1 className="text-3xl font-bold text-gray-900 mb-2">
            {data?.course.title}
          </h1>
          {data?.course.description && (
            <p className="text-gray-600 mb-2">{data.course.description}</p>
          )}
          <p className="text-sm text-gray-500">
            创建于 {data?.course.createdAt ? new Date(data.course.createdAt).toLocaleDateString('zh-CN') : ''}
          </p>
        </div>

        {/* Chapters List */}
        <div className="space-y-4">
          {data?.chapters.map(chapter => (
            <Card key={chapter.id}>
              <CardHeader className="cursor-pointer" onClick={() => toggleChapter(chapter.id)}>
                <div className="flex items-start justify-between">
                  <div className="flex-1">
                    <CardTitle className="text-lg">{chapter.title}</CardTitle>
                    {chapter.description && (
                      <p className="text-sm text-gray-600 mt-1">{chapter.description}</p>
                    )}
                    <div className="flex items-center gap-2 mt-2">
                      <Badge variant="outline">{chapter.difficulty}</Badge>
                      <span className="text-sm text-gray-500">
                        约 {chapter.estimatedTime} 分钟
                      </span>
                    </div>
                  </div>
                  <button className="p-2 hover:bg-gray-100 rounded">
                    {expandedChapters.has(chapter.id) ? (
                      <ChevronUp className="w-5 h-5" />
                    ) : (
                      <ChevronDown className="w-5 h-5" />
                    )}
                  </button>
                </div>
              </CardHeader>

              {expandedChapters.has(chapter.id) && (
                <CardContent className="border-t">
                  {/* Section Preview */}
                  {chapter.sections.length > 0 && (
                    <div className="mb-4">
                      <p className="text-sm font-medium text-gray-700 mb-2">小节预览：</p>
                      <ul className="space-y-1">
                        {chapter.sections.map(section => (
                          <li key={section.id} className="text-sm text-gray-600">
                            <span className="font-medium">{section.order}. {section.title}</span>
                            {section.keyPoints.length > 0 && (
                              <span className="text-gray-400 ml-2">
                                ({section.keyPoints.slice(0, 2).join(', ')}...)
                              </span>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Link to Chapter Detail */}
                  <Link href={`/chapters/${chapter.id}`}>
                    <Button variant="outline" size="sm">
                      查看完整内容
                    </Button>
                  </Link>
                </CardContent>
              )}
            </Card>
          ))}
        </div>
      </div>
    </div>
  );
}
