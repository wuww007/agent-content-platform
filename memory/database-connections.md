---
name: database-connections
description: 项目数据库连接配置，包含真实数据库和测试数据库的 URL 及 Prisma 技术栈
type: reference
originSessionId: bc656e29-5af8-47a6-a98e-36d63a0054aa
---
- **真实数据库 (Production/Dev)**:
  - 根目录 `.env`: `postgresql://user:password@localhost:5432/ai_tutorial`
  - `apps/web/.env`: `postgresql://user:password@localhost:5432/ai_tutorial`
  - `packages/shared/.env.example`: `postgresql://postgres:postgres@localhost:5432/agent_content_platform`

- **测试数据库**:
  - `packages/shared/.env.example`: `TEST_DATABASE_URL="postgresql://postgres:postgres@localhost:5432/agent_content_platform_test"`

- **技术栈**: Prisma ORM (`packages/shared/prisma/schema.prisma`) + PostgreSQL
