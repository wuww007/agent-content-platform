---
name: UI 页面与路由对应关系
description: 设计稿页面、前端路由、API 路由及功能对照表
type: project
originSessionId: 2b2a7bf6-bb83-48a6-b997-2e37504d5412
---
## 设计稿页面 (design.pen)

| 设计稿节点 | 页面名称 | 说明 |
|-----------|---------|------|
| `01 - 首页` | 首页 | 展示生成任务列表 |
| `01b - 创建课程弹窗` | 创建课程 | 输入技能描述和目标受众 |
| `02 - 任务详情页` | 任务详情 | 任务详情页基础框架 |
| `02b - 需求澄清-问题` | 需求澄清 | 显示澄清问题或教程方案选择 |
| `02c - 研究审核-结果` | 搜索结果审核 | 展示搜索结果列表 |
| `02d - 大纲审核` | 大纲审核 | 展示章节大纲 |
| `02e - 章节审核` | 章节审核 | 展示章节内容 |
| `02f - 写作验证中` | 写作验证中 | 处理中状态页 |
| `02g - 已完成` | 已完成 | 成功完成状态 |
| `03 - 管理员审核页` | 管理员审核 | 管理后台基础框架 |
| `03b - 管理员-大纲审核` | 管理员大纲审核 | 管理员视角大纲审核 |
| `03c - 管理员-章节审核` | 管理员章节审核 | 管理员视角章节审核 |
| `03d - 管理员-习题审核` | 管理员习题审核 | 管理员视角习题审核 |

## 前端页面路由 (Next.js App Router)

| 路由 | 对应文件 | 对应设计稿 | 功能 |
|------|---------|-----------|------|
| `/` | `apps/web/app/page.tsx` | `01 - 首页` | 生成任务列表，显示状态/进度，支持删除失败任务 |
| `/generations/new` | `apps/web/app/generations/new/page.tsx` | `01b - 创建课程弹窗` | 创建新课程，输入技能描述和目标受众 |
| `/generations/[id]` | `apps/web/app/generations/[id]/page.tsx` | `02 - 任务详情页` 及其子状态页 (`02b`~`02g`) | 任务详情，根据状态显示：需求澄清、搜索结果审核、大纲/章节/习题审核提示、处理中/已完成/已拒绝/失败状态 |
| `/admin` | `apps/web/app/admin/page.tsx` | `03 - 管理员审核页` | 管理后台概览，统计待审核/进行中/已通过/已拒绝数量 |
| `/admin/reviews` | `apps/web/app/admin/reviews/page.tsx` | `03 - 管理员审核页` | 审核任务列表，按待审核/已完成/全部筛选 |
| `/admin/reviews/[id]` | `apps/web/app/admin/reviews/[id]/page.tsx` | `03b`/`03c`/`03d` | 审核详情页，根据 stage 显示不同内容：搜索结果/大纲/章节/习题 |

## API 路由

| 路由 | 方法 | 功能 |
|------|------|------|
| `/api/generations` | GET | 获取生成任务列表 |
| `/api/generations/[id]` | GET/DELETE | 获取/删除任务 |
| `/api/generations/[id]/clarification` | POST | 提交需求澄清答案或跳过 |
| `/api/generations/[id]/clarification/select` | POST | 选择教程方案 |
| `/api/generations/[id]/clarification/regenerate` | POST | 重新生成方案 |
| `/api/generate` | POST | 创建新课程生成任务 |
| `/api/status/[id]` | GET | 获取任务详情和状态 |
| `/api/review/[id]/submit-review` | POST | 用户侧提交审核（通过/拒绝/重新生成） |
| `/api/retry/[id]` | POST | 重试失败任务 |
| `/api/admin/reviews` | GET | 获取审核列表（支持 status/stage 筛选） |
| `/api/admin/reviews/[id]` | GET | 获取审核详情 |
| `/api/admin/reviews/[id]/action` | POST | 执行审核操作（APPROVE/REJECT/REGENERATE/FORCE_RESUME） |
| `/api/health` | GET | 健康检查 |
| `/api/health/worker` | GET | Worker 状态 |

## 设计稿与代码对应关系说明

- **首页**: `01 - 首页` 对应 `/`
- **创建课程**: `01b - 创建课程弹窗` 对应 `/generations/new`
- **任务详情**: `02 - 任务详情页` 是一个统一的动态路由页面 `/generations/[id]`，根据 `status` 和 `currentReviewStage` 显示 `02b`~`02g` 的各种状态内容
- **管理后台**: `03 - 管理员审核页` 对应 `/admin` 和 `/admin/reviews`
- **审核详情**: `/admin/reviews/[id]` 是一个统一的动态路由页面，根据 `stage` 显示 `03b`~`03d` 的对应审核内容
