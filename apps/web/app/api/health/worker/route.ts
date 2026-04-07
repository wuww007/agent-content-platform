import { NextResponse } from 'next/server';
import { Queue } from 'bullmq';
import Redis from 'ioredis';

const redisConnection = {
  host: process.env.REDIS_HOST || 'localhost',
  port: parseInt(process.env.REDIS_PORT || '6379'),
};

const generationQueue = new Queue('tutorial-generation', {
  connection: redisConnection,
});

// 创建独立的 Redis 客户端用于执行 keys 命令
const redisClient = new Redis(redisConnection);

export async function GET() {
  try {
    // 检查队列是否可访问
    await generationQueue.waitUntilReady();

    // 获取队列统计
    const [waiting, active, completed, failed, delayed] = await Promise.all([
      generationQueue.getWaitingCount(),
      generationQueue.getActiveCount(),
      generationQueue.getCompletedCount(),
      generationQueue.getFailedCount(),
      generationQueue.getDelayedCount(),
    ]);

    // 检查是否有 worker 在运行（通过检查是否有活跃任务或等待任务被处理）
    // 注意：BullMQ 本身不提供直接查询 worker 数量的 API
    // 但可以通过检查 Redis 中的 worker 键来判断
    const workerKeys = await redisClient.keys('bull:tutorial-generation:*:id');

    return NextResponse.json({
      status: 'healthy',
      workers: workerKeys.length,
      queue: {
        waiting,
        active,
        completed,
        failed,
        delayed,
      },
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('Worker health check failed:', error);
    return NextResponse.json(
      {
        status: 'unhealthy',
        error: '无法连接到任务队列，请检查 Worker 是否运行',
        timestamp: new Date().toISOString(),
      },
      { status: 503 }
    );
  }
}
