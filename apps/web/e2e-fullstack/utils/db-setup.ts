/**
 * E2E Fullstack Test Database Setup
 *
 * Handles test database creation, migration, and cleanup for the
 * fullstack e2e test suite. Adapted from worker integration test setup.
 *
 * Usage:
 *   import { setupTestDatabase, teardownTestDatabase, getTestPrisma, cleanDatabase } from './db-setup';
 */

import { PrismaClient, Prisma } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ||
  'postgresql://user:password@localhost:5432/agent_content_platform_fullstack_e2e';

function parseDatabaseUrl(url: string) {
  const match = url.match(/postgresql:\/\/([^:]+):([^@]+)@([^:]+):(\d+)\/(.+)/);
  if (!match) {
    throw new Error('Invalid database URL format');
  }
  return {
    user: match[1],
    password: match[2],
    host: match[3],
    port: parseInt(match[4], 10),
    database: match[5],
  };
}

const dbConfig = parseDatabaseUrl(TEST_DATABASE_URL);

// Singleton test Prisma client
let testPrismaInstance: PrismaClient | null = null;
let testPool: Pool | null = null;

export function getTestPrisma(): PrismaClient {
  if (!testPrismaInstance) {
    testPool = new Pool({ connectionString: TEST_DATABASE_URL });
    const testAdapter = new PrismaPg(testPool);
    testPrismaInstance = new PrismaClient({
      adapter: testAdapter,
    } as Prisma.PrismaClientOptions);
  }
  return testPrismaInstance;
}

async function checkPostgresServer(): Promise<boolean> {
  try {
    const pool = new Pool({
      host: dbConfig.host,
      port: dbConfig.port,
      user: dbConfig.user,
      password: dbConfig.password,
      database: 'postgres',
    });
    await pool.query('SELECT 1');
    await pool.end();
    return true;
  } catch {
    return false;
  }
}

async function createTestDatabase(): Promise<void> {
  const pool = new Pool({
    host: dbConfig.host,
    port: dbConfig.port,
    user: dbConfig.user,
    password: dbConfig.password,
    database: 'postgres',
  });

  try {
    const result = await pool.query(
      'SELECT 1 FROM pg_database WHERE datname = $1',
      [dbConfig.database],
    );

    if (result.rowCount === 0) {
      console.log(`[db-setup] Creating test database: ${dbConfig.database}`);
      await pool.query(`CREATE DATABASE "${dbConfig.database}"`);
      console.log('[db-setup] Test database created');
    } else {
      console.log(`[db-setup] Test database already exists: ${dbConfig.database}`);
    }
  } finally {
    await pool.end();
  }
}

function runMigrations(): void {
  console.log('[db-setup] Running database migrations...');
  const sharedPackagePath = resolve(__dirname, '../../../../packages/shared');
  execSync('npx prisma migrate deploy', {
    env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL },
    stdio: 'pipe',
    cwd: sharedPackagePath,
  });
  console.log('[db-setup] Migrations completed');
}

/**
 * Clean all tables in dependency order (respecting foreign keys)
 */
export async function cleanDatabase(): Promise<void> {
  const prisma = getTestPrisma();
  await prisma.$transaction([
    prisma.section.deleteMany(),
    prisma.searchResult.deleteMany(),
    prisma.generationReview.deleteMany(),
    prisma.chapter.deleteMany(),
    prisma.course.deleteMany(),
    prisma.langGraphCheckpoint.deleteMany(),
    prisma.tutorialGeneration.deleteMany(),
  ]);
  console.log('[db-setup] Database cleaned');
}

export async function setupTestDatabase(): Promise<void> {
  const serverAvailable = await checkPostgresServer();
  if (!serverAvailable) {
    throw new Error(
      `[db-setup] Cannot connect to PostgreSQL at ${dbConfig.host}:${dbConfig.port}. ` +
        'Ensure PostgreSQL is running.',
    );
  }

  await createTestDatabase();
  runMigrations();

  const prisma = getTestPrisma();
  await prisma.$connect();
  console.log('[db-setup] Connected to test database');

  // Clean before tests start
  await cleanDatabase();
}

export async function teardownTestDatabase(): Promise<void> {
  if (testPrismaInstance) {
    await testPrismaInstance.$disconnect();
    testPrismaInstance = null;
  }
  if (testPool) {
    await testPool.end();
    testPool = null;
  }
  console.log('[db-setup] Disconnected from test database');
}
