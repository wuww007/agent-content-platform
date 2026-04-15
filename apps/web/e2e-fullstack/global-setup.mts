/**
 * Global Setup and Teardown for Fullstack E2E Tests
 *
 * This single file exports both globalSetup and globalTeardown for Playwright.
 * They are in one file to avoid circular import issues.
 *
 * Setup runs before all e2e-fullstack tests:
 *   - Checks PostgreSQL is available
 *   - Creates test database if needed
 *   - Runs Prisma migrations
 *   - Cleans all tables
 *
 * Teardown runs after all tests complete:
 *   - Disconnects from test database
 */

import { PrismaClient, Prisma } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { existsSync } from 'fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ||
  'postgresql://user:password@localhost:5432/agent_content_platform_fullstack_e2e';

function parseDatabaseUrl(url: string) {
  const match = url.match(/postgresql:\/\/([^:]+):([^@]+)@([^:]+):(\d+)\/(.+)/);
  if (!match) throw new Error('Invalid database URL format');
  return { user: match[1], password: match[2], host: match[3], port: parseInt(match[4], 10), database: match[5] };
}

const dbConfig = parseDatabaseUrl(TEST_DATABASE_URL);

let testPrismaInstance: PrismaClient | null = null;
let testPool: Pool | null = null;

function getTestPrisma(): PrismaClient {
  if (!testPrismaInstance) {
    testPool = new Pool({ connectionString: TEST_DATABASE_URL });
    const testAdapter = new PrismaPg(testPool);
    testPrismaInstance = new PrismaClient({ adapter: testAdapter } as Prisma.PrismaClientOptions);
  }
  return testPrismaInstance;
}

async function checkPostgresServer(): Promise<boolean> {
  try {
    const pool = new Pool({ host: dbConfig.host, port: dbConfig.port, user: dbConfig.user, password: dbConfig.password, database: 'postgres' });
    await pool.query('SELECT 1');
    await pool.end();
    return true;
  } catch { return false; }
}

async function createTestDatabase(): Promise<void> {
  const pool = new Pool({ host: dbConfig.host, port: dbConfig.port, user: dbConfig.user, password: dbConfig.password, database: 'postgres' });
  try {
    // Check if database exists
    const result = await pool.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbConfig.database]);
    if (result.rowCount === 0) {
      console.log(`[global-setup] Creating test database: ${dbConfig.database}`);
      await pool.query(`CREATE DATABASE "${dbConfig.database}"`);
    } else {
      // Drop and recreate to ensure fresh schema (e2e tests need clean state)
      console.log(`[global-setup] Dropping existing test database to ensure fresh schema: ${dbConfig.database}`);
      // Terminate all connections to the database before dropping
      await pool.query(`
        SELECT pg_terminate_backend(pg_stat_activity.pid)
        FROM pg_stat_activity
        WHERE pg_stat_activity.datname = $1
          AND pid <> pg_backend_pid()
      `, [dbConfig.database]);
      await pool.query(`DROP DATABASE "${dbConfig.database}"`);
      console.log(`[global-setup] Creating fresh test database: ${dbConfig.database}`);
      await pool.query(`CREATE DATABASE "${dbConfig.database}"`);
    }
  } finally { await pool.end(); }
}

function runMigrations(): void {
  console.log('[global-setup] Running migrations...');
  // __dirname is apps/web/e2e-fullstack
  //   '../..' = apps/web
  //   '../../..' = apps
  //   '../../../..' = project root
  const projectRoot = resolve(__dirname, '../../..');
  const sharedPackagePath = resolve(projectRoot, 'packages/shared');
  const prismaBin = resolve(projectRoot, 'node_modules/.bin/prisma');

  if (!existsSync(prismaBin)) {
    throw new Error(`prisma binary not found at ${prismaBin}`);
  }

  execFileSync(prismaBin, ['migrate', 'deploy'], {
    env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL },
    stdio: 'inherit',
    cwd: sharedPackagePath,
  });
}

async function cleanDatabase(): Promise<void> {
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
}

async function setupTestDatabase(): Promise<void> {
  const serverAvailable = await checkPostgresServer();
  if (!serverAvailable) throw new Error(`[global-setup] Cannot connect to PostgreSQL at ${dbConfig.host}:${dbConfig.port}`);
  await createTestDatabase();
  runMigrations();
  const prisma = getTestPrisma();
  await prisma.$connect();
  await cleanDatabase();
}

async function teardownTestDatabase(): Promise<void> {
  if (testPrismaInstance) { await testPrismaInstance.$disconnect(); testPrismaInstance = null; }
  if (testPool) { await testPool.end(); testPool = null; }
}

// --- Playwright global hooks ---

export default async function globalSetup() {
  console.log('[global-setup] Starting...');
  await setupTestDatabase();
  console.log('[global-setup] Done');
}

export async function globalTeardown() {
  console.log('[global-teardown] Starting...');
  await teardownTestDatabase();
  console.log('[global-teardown] Done');
}
