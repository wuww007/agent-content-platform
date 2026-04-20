const env = process.env.NODE_ENV || 'development';
process.env.LANGCHAIN_PROJECT = process.env.LANGCHAIN_PROJECT || `course-generation-${env}`;

import { NextRequest, NextResponse } from 'next/server';
import { Queue } from 'bullmq';
import { prisma } from '@agent/shared/db';
import { GenerationStatus } from '@prisma/client';
import { z } from 'zod';
import { logger } from '@/lib/logger';

const generateRequestSchema = z.object({
  skillDescription: z.string().min(10, '技能描述至少需要10个字符').max(2000, '技能描述不能超过2000字符'),
  targetAudience: z.string().min(1, '目标受众不能为空').max(100, '目标受众不能超过100字符'),
});

const redisConnection = {
  host: process.env.REDIS_HOST || 'localhost',
  port: parseInt(process.env.REDIS_PORT || '6379'),
};

const generationQueue = new Queue('tutorial-generation', {
  connection: redisConnection,
});

export async function POST(request: NextRequest) {
  const requestId = crypto.randomUUID();
  const requestLogger = logger.child({ requestId, path: '/api/generate' });

  try {
    const body = await request.json();
    requestLogger.debug({ body }, 'Received generate request');

    const validated = generateRequestSchema.parse(body);

    // 先检查队列是否可用（Redis 连接）
    try {
      await generationQueue.waitUntilReady();
    } catch (queueError) {
      requestLogger.error({ error: queueError }, 'Queue not available');
      return NextResponse.json(
        { error: '任务队列不可用，请检查 Worker 是否已启动', requestId },
        { status: 503 }
      );
    }

    const generation = await prisma.tutorialGeneration.create({
      data: {
        topic: '自动生成中...',  // 临时占位符，将由AI生成
        skillDescription: validated.skillDescription,
        targetAudience: validated.targetAudience,
        status: GenerationStatus.RESEARCHING,
      },
    });

    requestLogger.info({ generationId: generation.id }, 'Created generation record');

    await generationQueue.add(
      'generate-tutorial',
      {
        generationId: generation.id,
        topic: generation.topic,
        targetAudience: validated.targetAudience,
        skillDescription: validated.skillDescription,  // 新增
      },
      {
        jobId: generation.id,
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: 5000,
        },
      }
    );

    requestLogger.info({ generationId: generation.id }, 'Queued generation job');

    return NextResponse.json({
      generationId: generation.id,
      status: generation.status,
      message: 'Tutorial generation started',
    }, { status: 202 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      requestLogger.warn({ issues: error.issues }, 'Validation failed');
      return NextResponse.json(
        {
          error: 'Validation failed',
          details: error.issues.map((issue: z.ZodIssue) => ({
            field: issue.path.join('.'),
            message: issue.message,
          })),
        },
        { status: 400 }
      );
    }

    requestLogger.error({ error }, 'Failed to queue tutorial generation');
    return NextResponse.json(
      { error: 'Internal server error', requestId },
      { status: 500 }
    );
  }
}
