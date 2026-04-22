import { NextResponse } from 'next/server';
import { prisma } from '@agent/shared/db';

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;

    const course = await prisma.course.findUnique({
      where: { id },
      include: {
        chapters: {
          orderBy: { order: 'asc' },
          include: {
            sections: {
              orderBy: { order: 'asc' },
            },
          },
        },
      },
    });

    if (!course) {
      return NextResponse.json(
        { error: '课程不存在' },
        { status: 404 }
      );
    }

    return NextResponse.json({
      course: {
        id: course.id,
        title: course.title,
        description: course.description,
        createdAt: course.createdAt,
        slug: course.slug,
      },
      chapters: course.chapters.map(chapter => ({
        id: chapter.id,
        title: chapter.title,
        description: chapter.description,
        difficulty: chapter.difficulty,
        estimatedTime: chapter.estimatedTime,
        order: chapter.order,
        sections: chapter.sections.map(section => ({
          id: section.id,
          title: section.title,
          keyPoints: section.keyPoints,
          order: section.order,
        })),
      })),
    });
  } catch (error) {
    console.error('Failed to fetch tutorial:', error);
    return NextResponse.json(
      { error: '获取教程失败' },
      { status: 500 }
    );
  }
}
