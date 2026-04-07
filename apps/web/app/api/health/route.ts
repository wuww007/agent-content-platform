import { NextResponse } from 'next/server';
import { prisma } from '@agent/shared/db';
import { logger } from '@/lib/logger';

export async function GET() {
  const checks: Record<string, { status: 'ok' | 'error'; message?: string }> = {};
  let overallStatus: 'healthy' | 'degraded' | 'unhealthy' = 'healthy';

  // 数据库检查
  try {
    await prisma.$queryRaw`SELECT 1`;
    checks.database = { status: 'ok' };
  } catch (error) {
    checks.database = {
      status: 'error',
      message: error instanceof Error ? error.message : 'Database connection failed',
    };
    overallStatus = 'unhealthy';
    logger.error({ err: error }, 'Health check: Database connection failed');
  }

  // 返回健康状态
  const statusCode = overallStatus === 'healthy' ? 200 : 503;

  return NextResponse.json(
    {
      status: overallStatus,
      timestamp: new Date().toISOString(),
      version: process.env.npm_package_version || 'unknown',
      checks,
    },
    { status: statusCode }
  );
}
