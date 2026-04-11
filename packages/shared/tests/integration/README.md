# Integration Tests for @agent/shared

This directory contains integration tests for the shared package. Integration tests use a real PostgreSQL database to verify that database operations and workflows function correctly together.

## Automatic Setup

The integration tests now automatically:
1. **Create the test database** if it doesn't exist
2. **Run database migrations** before tests start
3. **Clean up data** between tests

You just need to ensure PostgreSQL is running!

## Quick Start

### 1. Start PostgreSQL

Using Docker (recommended):

```bash
docker run -d \
  --name agent-content-postgres \
  -e POSTGRES_USER=postgres \
  -e POSTGRES_PASSWORD=postgres \
  -e POSTGRES_DB=postgres \
  -p 5432:5432 \
  postgres:15
```

Or use an existing PostgreSQL instance.

### 2. Run Tests

```bash
cd packages/shared

# Run all tests (unit + integration)
npm run test:all

# Run only integration tests
npm run test:integration

# Run only unit tests
npm run test
```

That's it! The tests will automatically:
- Create `agent_content_platform_test` database
- Run Prisma migrations
- Execute the tests

## Environment Variables

Optionally, you can customize the test database URL:

```bash
# Default: postgresql://postgres:postgres@localhost:5432/agent_content_platform_test
export TEST_DATABASE_URL="postgresql://user:pass@localhost:5432/my_test_db"

npm run test:integration
```

## Running Tests

### Run all tests (unit + integration):

```bash
npm run test:all
```

### Run only integration tests:

```bash
npm run test:integration
```

### Run integration tests in watch mode:

```bash
npm run test:integration:watch
```

### Run specific integration test file:

```bash
npx vitest run --config vitest.integration.config.ts tests/integration/database/tutorial-generation.test.ts
```

### Reset test database (if migrations fail):

```bash
# The test setup will handle this automatically in most cases
# But you can manually reset if needed:

# Using psql
dropdb agent_content_platform_test
createdb agent_content_platform_test

# Or using Docker
docker exec agent-content-postgres dropdb -U postgres agent_content_platform_test
docker exec agent-content-postgres createdb -U postgres agent_content_platform_test
```

## Test Structure

```
tests/integration/
├── setup.ts                    # Test setup with auto database creation
├── README.md                   # This file
├── database/                   # Database operation tests
│   ├── tutorial-generation.test.ts
│   ├── checkpointer.test.ts
│   └── course.test.ts
├── core/                       # Core utility tests
│   └── errors.test.ts
└── graph/                      # LangGraph workflow tests
    └── graph-workflow.test.ts
```

### Database Tests

- **tutorial-generation.test.ts**: Tests CRUD operations for TutorialGeneration, relations with SearchResult and GenerationReview, and state tracking.
- **checkpointer.test.ts**: Tests the PrismaCheckpointer implementation for LangGraph state persistence.
- **course.test.ts**: Tests Course and Chapter operations, including AI generation status tracking and sections.

### Core Tests

- **errors.test.ts**: Tests error classes and their behavior.

### Graph Tests

- **graph-workflow.test.ts**: Tests the complete tutorial generation workflow using mocked external dependencies.

## Writing New Integration Tests

1. Import the test utilities:

```typescript
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { getTestPrisma, cleanDatabase, setupIntegrationTests, teardownIntegrationTests } from '../setup.js';

const testPrisma = getTestPrisma();
```

2. Use the standard test lifecycle:

```typescript
describe('My Feature', () => {
  beforeAll(async () => {
    await setupIntegrationTests(); // Auto-creates DB and runs migrations
  });

  beforeEach(async () => {
    await cleanDatabase(); // Cleans data between tests
  });

  afterAll(async () => {
    await teardownIntegrationTests(); // Cleanup connections
  });

  it('should do something', async () => {
    // Your test code using testPrisma
    const result = await testPrisma.tutorialGeneration.create({
      data: { topic: 'Test', targetAudience: 'beginner', status: 'RESEARCHING' }
    });
    expect(result.topic).toBe('Test');
  });
});
```

## Best Practices

1. **Always use `beforeEach(cleanDatabase)`** to ensure test isolation
2. **Use transactions** for complex operations that need rollback
3. **Mock external services** (LLM APIs, search APIs) to avoid network calls
4. **Test happy paths and edge cases** for database operations
5. **Verify state changes** in the database after operations

## Troubleshooting

### "Cannot connect to PostgreSQL server"

PostgreSQL is not running. Start it with:

```bash
docker run -d \
  --name agent-content-postgres \
  -e POSTGRES_PASSWORD=postgres \
  -p 5432:5432 \
  postgres:15
```

### "Failed to run database migrations"

Migrations files might be missing. Generate them:

```bash
npx prisma migrate dev --name init
```

### "Permission denied to create database"

Your PostgreSQL user needs CREATEDB permission:

```bash
# Connect as superuser
psql -U postgres

# Grant permission
ALTER USER your_user CREATEDB;
```

### Connection Timeouts

If tests timeout on first run, migrations might be slow. Subsequent runs will be faster.

## CI/CD Integration

For CI environments, you can use GitHub Actions or similar:

```yaml
# .github/workflows/test.yml example
name: Tests

on: [push, pull_request]

jobs:
  test:
    runs-on: ubuntu-latest
    
    services:
      postgres:
        image: postgres:15
        env:
          POSTGRES_PASSWORD: postgres
        options: >-
          --health-cmd pg_isready
          --health-interval 10s
          --health-timeout 5s
          --health-retries 5
        ports:
          - 5432:5432

    steps:
      - uses: actions/checkout@v3
      - uses: actions/setup-node@v3
        with:
          node-version: '20'
      - run: npm ci
      - run: npm run test:all
        env:
          TEST_DATABASE_URL: postgresql://postgres:postgres@localhost:5432/agent_content_platform_test
```
