import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@agent/shared/db';
import { ReviewStage } from '@prisma/client';

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status') || 'pending';
    const stage = searchParams.get('stage') as ReviewStage | null;
    const generationId = searchParams.get('generationId');

    const reviews = await prisma.generationReview.findMany({
      where: {
        // 如果指定了状态筛选
        ...(status === 'pending' ? { action: null } : {}),
        ...(status === 'completed' ? { action: { not: null } } : {}),
        // 如果指定了阶段
        ...(stage ? { stage } : {}),
        // 如果指定了generationId
        ...(generationId ? { generationId } : {}),
      },
      orderBy: {
        createdAt: 'desc',
      },
      include: {
        generation: {
          select: {
            id: true,
            topic: true,
            targetAudience: true,
            status: true,
          },
        },
      },
    });

    return NextResponse.json({ reviews });
  } catch (error) {
    console.error('Failed to get reviews:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
