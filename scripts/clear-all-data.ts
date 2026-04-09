#!/usr/bin/env tsx
/**
 * 清空所有数据脚本
 * 删除 PostgreSQL 数据库和 Redis 中的所有数据
 * ⚠️ 危险操作！执行前会要求确认
 */

import 'dotenv/config';
import { prisma } from '@agent/shared/db';
import Redis from 'ioredis';
import readline from 'readline';

// Redis 配置
const redisHost = process.env.REDIS_HOST || 'localhost';
const redisPort = parseInt(process.env.REDIS_PORT || '6379');

const redis = new Redis({
  host: redisHost,
  port: redisPort,
});

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

function question(prompt: string): Promise<string> {
  return new Promise((resolve) => {
    rl.question(prompt, resolve);
  });
}

async function clearPostgreSQL() {
  console.log('\n📦 正在清空 PostgreSQL 数据库...');

  // 获取所有表名（排除 migrations 表）
  const tables = await prisma.$queryRaw<Array<{ tablename: string }>>`
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public'
    AND tablename NOT LIKE '_prisma_%'
    AND tablename NOT LIKE 'pg_%'
  `;

  // 禁用外键约束检查
  await prisma.$executeRawUnsafe('SET session_replication_role = replica;');

  for (const { tablename } of tables) {
    await prisma.$executeRawUnsafe(`TRUNCATE TABLE "${tablename}" CASCADE;`);
    console.log(`  ✓ 已清空: ${tablename}`);
  }

  // 恢复外键约束检查
  await prisma.$executeRawUnsafe('SET session_replication_role = DEFAULT;');

  console.log(`✅ PostgreSQL: 已清空 ${tables.length} 张表`);
}

async function clearRedis() {
  console.log('\n🔴 正在清空 Redis...');

  // 获取所有 BullMQ 队列的 keys
  const queueKeys = await redis.keys('bull:*');
  const bullKeys = await redis.keys('bullmq:*');
  const allKeys = [...queueKeys, ...bullKeys];

  if (allKeys.length > 0) {
    // 使用 pipeline 批量删除
    const pipeline = redis.pipeline();
    for (const key of allKeys) {
      pipeline.del(key);
    }
    await pipeline.exec();
  }

  // 刷新整个数据库（可选，更安全的方式是指定 DB）
  // await redis.flushdb();

  await redis.quit();

  console.log(`✅ Redis: 已删除 ${allKeys.length} 个 keys`);
  console.log('   队列: tutorial-generation');
}

async function main() {
  console.log('╔════════════════════════════════════════════════════════╗');
  console.log('║  ⚠️  危险操作: 这将删除所有数据库和 Redis 数据！        ║');
  console.log('║                                                         ║');
  console.log('║  环境:                                                  ║');
  console.log(`║    - DATABASE_URL: ${(process.env.DATABASE_URL || 'postgresql://localhost:5432').substring(0, 30)}...   ║`);
  console.log(`║    - REDIS: ${redisHost}:${redisPort}                              ║`);
  console.log('╚════════════════════════════════════════════════════════╝');

  const confirm1 = await question('\n请输入 "DELETE" 以确认删除所有数据: ');
  if (confirm1 !== 'DELETE') {
    console.log('❌ 操作已取消');
    rl.close();
    return;
  }

  const confirm2 = await question('再次确认，这将无法恢复！请输入 "YES": ');
  if (confirm2 !== 'YES') {
    console.log('❌ 操作已取消');
    rl.close();
    return;
  }

  console.log('\n🚀 开始清空数据...\n');

  try {
    await clearPostgreSQL();
    await clearRedis();

    console.log('\n✨ 所有数据已清空！');
  } catch (error) {
    console.error('\n❌ 错误:', error);
    process.exit(1);
  } finally {
    rl.close();
  }
}

main();
