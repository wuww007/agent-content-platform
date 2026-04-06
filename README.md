# AI Content Platform

基于 Turborepo + Next.js + Prisma 的 AI 课程内容生成平台。

## 架构

```
agent-content-platform/
├── apps/
│   ├── web/                 # Next.js 应用 (API + 管理界面)
│   └── worker/              # BullMQ Worker 进程
├── packages/
│   └── shared/              # 共享代码 (agents, core, prisma)
└── turbo.json               # Turborepo 配置
```

## 技术栈

- **框架**: Next.js 16 + React 19
- **语言**: TypeScript 5.7
- **样式**: Tailwind CSS 4
- **数据库**: PostgreSQL + Prisma 7.6
- **队列**: BullMQ + Redis
- **AI**: LangChain + Anthropic Claude
- **包管理**: Turborepo + npm workspaces

## 快速开始

### 1. 安装依赖

```bash
cd agent-content-platform
npm install
```

### 2. 配置环境变量

```bash
cp .env.example .env
# 编辑 .env 文件，配置数据库和 API 密钥
```

### 3. 初始化数据库

```bash
npm run db:generate
npm run db:migrate
# 或
npm run db:push
```

### 4. 开发模式

```bash
# 启动所有服务 (Web + Worker)
npm run dev

# 单独启动
npm run dev -- --filter web
npm run dev -- --filter worker
```

### 5. 访问界面

打开 http://localhost:3000 使用管理界面

## 生产部署

```bash
npm run build
npm start
```

## 常用命令

| 命令 | 说明 |
|------|------|
| `npm run dev` | 启动所有开发服务 |
| `npm run build` | 构建所有应用 |
| `npm run db:generate` | 生成 Prisma Client |
| `npm run db:migrate` | 运行数据库迁移 |
| `npm run db:studio` | 打开 Prisma Studio |

## API 端点

| 方法 | 路径 | 说明 |
|------|------|------|
| POST | `/api/generate` | 创建生成任务 |
| GET | `/api/generations` | 获取任务列表 |
| GET | `/api/status/[id]` | 获取任务详情 |
| POST | `/api/review/[id]/[action]` | 审核操作 (approve/reject/revise) |

## License

MIT
