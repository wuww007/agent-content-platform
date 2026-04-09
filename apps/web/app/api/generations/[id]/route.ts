import { NextResponse } from 'next/server';
import { prisma } from '@agent/shared/db';

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;

    const generation = await prisma.tutorialGeneration.findUnique({
      where: { id },
    });

    if (!generation) {
      return NextResponse.json(
        { error: '任务不存在' },
        { status: 404 }
      );
    }

    if (generation.status !== 'FAILED') {
      return NextResponse.json(
        { error: '只能删除失败的任务' },
        { status: 400 }
      );
    }

    await prisma.tutorialGeneration.delete({
      where: { id },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Failed to delete generation:', error);
    return NextResponse.json(
      { error: '删除失败' },
      { status: 500 }
    );
  }
}
