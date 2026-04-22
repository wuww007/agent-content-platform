import { NextResponse } from 'next/server';
import { prisma } from '@agent/shared/db';

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;

    const chapter = await prisma.chapter.findUnique({
      where: { id },
      include: {
        course: {
          select: {
            id: true,
            title: true,
            slug: true,
          },
        },
        sections: {
          orderBy: { order: 'asc' },
        },
      },
    });

    if (!chapter) {
      return NextResponse.json(
        { error: '章节不存在' },
        { status: 404 }
      );
    }

    return NextResponse.json({
      chapter: {
        id: chapter.id,
        title: chapter.title,
        description: chapter.description,
        difficulty: chapter.difficulty,
        estimatedTime: chapter.estimatedTime,
        order: chapter.order,
      },
      course: chapter.course,
      sections: chapter.sections.map(section => ({
        id: section.id,
        title: section.title,
        keyPoints: section.keyPoints,
        targetLength: section.targetLength,
        content: section.content || section.publishedContent,
        order: section.order,
      })),
    });
  } catch (error) {
    console.error('Failed to fetch chapter:', error);
    return NextResponse.json(
      { error: '获取章节失败' },
      { status: 500 }
    );
  }
}
