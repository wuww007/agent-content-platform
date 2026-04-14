# apps/web UI 集成测试设计文档

## 目标

为 `apps/web` 的核心用户路径增加集成测试，使用 React Testing Library + MSW 在 Node 环境渲染页面，通过结构化断言验证每个场景下 UI 是否与 design.pen 设计稿一致、交互是否有问题。

---

## 1. 测试架构

在 `apps/web` 内独立搭建测试栈，不混入 `packages/shared` 的 vitest 配置：

| 工具 | 用途 |
|---|---|
| **vitest** v3 | 测试运行器 |
| **@vitejs/plugin-react** | JSX/TSX 组件渲染支持 |
| **@testing-library/react** | 组件/页面渲染与 DOM 查询 |
| **@testing-library/jest-dom** | 扩展断言（`toBeInTheDocument` 等） |
| **@testing-library/user-event** | 模拟用户交互 |
| **msw** v2 | Mock `/api/*` 请求 |

**路由 Mock 策略**：不引入 `next-router-mock`，而是通过 Vitest 直接 mock `next/navigation` 的 `useRouter`、`useParams` 等 hook，避免社区包与 Next.js App Router 版本不同步的风险。

**MSW 兼容性处理**：Next.js App Router 内部会 patch `fetch` 用于缓存和请求去重，可能导致 MSW 拦截失效。在 `test/setup.ts` 中通过 `vi.stubGlobal('fetch', globalThis.fetch)` 恢复原生 `fetch`，确保 MSW v2 能正确拦截请求。

---

## 2. 目录结构

测试文件不放在 `app/` 内部，避免被 Next.js 构建或路由误识别，统一放到 `test/pages/` 并镜像 `app/` 结构：

```
apps/web/
├── vitest.config.ts
├── test/
│   ├── setup.ts                 # 全局 cleanup + msw server start + fetch stub
│   ├── mocks/
│   │   ├── server.ts            # msw node server
│   │   ├── handlers.ts          # 集中定义所有 API mock handlers
│   │   └── factories.ts         # mock generation 数据工厂函数
│   ├── utils/
│   │   └── render-page.tsx      # 封装 render + mock router context
│   └── pages/
│       ├── page.test.tsx                          # 首页
│       ├── generations/
│       │   ├── new/
│       │   │   └── page.test.tsx                  # 创建课程
│       │   └── [id]/
│       │       └── page.test.tsx                  # 任务详情
├── app/
│   ├── page.tsx
│   ├── generations/
│   │   ├── new/
│   │   │   └── page.tsx
│   │   └── [id]/
│       │   └── page.tsx
```

---

## 3. 断言策略：结构化断言 + `data-testid`

为降低测试对文案的耦合，在关键结构元素上增加 `data-testid` 属性（如 `data-testid="generation-card"`、`data-testid="submit-btn"`）。测试优先使用 `data-testid` 做定位，文案断言仅用于验证用户可见的关键信息（如标题、Toast）。

---

## 4. 页面级测试用例

### 4.1 首页 `test/pages/page.test.tsx`（对应设计稿 01 - 首页）

| # | 场景 | 断言要点 |
|---|---|---|
| 1 | 加载中 | 显示 "加载中..."；Worker 状态 "检查中..." |
| 2 | 空列表 | 显示 "暂无任务"；存在 "创建新课程" 按钮 |
| 3 | 有任务列表 | 渲染任务主题、时间、章节数；状态 Badge 正确；存在 "查看" 按钮 |
| 4 | 失败任务 | 出现 "删除" 按钮；点击后触发 `confirm` 并调用 DELETE API |
| 5 | Worker 健康 | 显示 "Worker 运行中 (n个)" 绿色状态 |
| 6 | 导航链接 | "创建新课程" 和 "管理后台" 链接 `href` 正确 |
| 7 | 网络异常 | API 请求失败时显示错误 Toast |

### 4.2 创建课程 `test/pages/generations/new/page.test.tsx`（对应设计稿 01b）

| # | 场景 | 断言要点 |
|---|---|---|
| 1 | 初始渲染 | 标题 "创建新课程"；存在技能描述 textarea、目标受众 input、"开始生成" 按钮 |
| 2 | Worker 未运行 | 按钮 disabled，显示 "Worker 未运行" |
| 3 | Worker 运行中 | 按钮 enabled，显示 "开始生成" |
| 4 | 表单验证 | 未填写技能描述时提交按钮行为正确（HTML5 `required` 阻止提交） |
| 5 | 表单提交成功 | POST `/api/generate` 后路由跳转到 `/generations/:id` |
| 6 | 503 响应 | 提交后显示 Toast "Worker 未运行..." |
| 7 | 网络异常 | fetch 失败时显示 Toast "网络错误" |
| 8 | 防重复提交 | 快速双击提交按钮只触发一次 POST |

### 4.3 任务详情 `test/pages/generations/[id]/page.test.tsx`（对应设计稿 02 ~ 02g）

| # | 状态 | 断言要点 |
|---|---|---|
| 1 | 加载中 | 显示 "加载中..." |
| 2 | 任务不存在 | 显示 "任务不存在" |
| 3 | **APPROVED** | 显示 "课程生成完成"；存在 "查看课程" 和 "返回首页" 按钮 |
| 4 | **REJECTED** | 显示 "任务已拒绝"；存在 "返回首页" |
| 5 | **FAILED** | 显示 "生成失败"；存在 "重试任务" 和 "删除任务"；选择重试步骤后提交 |
| 6 | **FAILED + 重试失败** | 重试 API 返回错误时显示 Toast |
| 7 | **处理中** | 显示对应状态标签和 spinner 图标；有进度条时显示 `ready/total` |
| 8 | **PENDING_REVIEW + REQUIREMENT_CLARIFICATION（问题模式）** | 显示澄清问题卡片；存在 "跳过"、"提交回答" 按钮；未回答时提交显示 Toast |
| 9 | **PENDING_REVIEW + REQUIREMENT_CLARIFICATION（方案模式）** | 显示 SchemeCard 列表；选择后 "确认选择" enabled；存在 "重新生成" |
| 10 | **PENDING_REVIEW + RESEARCH_REVIEW** | 显示搜索结果列表；统计文案正确；存在 "通过/拒绝/重新生成" 和审核意见输入框 |
| 11 | **PENDING_REVIEW + OUTLINE_REVIEW** | 显示 "该阶段内容需要前往审核管理页面查看" 提示；存在 `/admin/reviews/:id` 链接 |
| 12 | 轮询刷新 | 进入非终态页面后，MSW 可验证定时轮询请求被正确发起 |
| 13 | 防重复点击 | 快速双击 "提交回答" 只触发一次 POST |

---

## 5. Mock 策略

使用 **MSW v2** 的 `setupServer` 在 Node 环境拦截 `fetch`。所有 handler 集中定义在 `test/mocks/handlers.ts`，按路由分组：

- `GET /api/generations`
- `GET /api/health/worker`
- `GET /api/status/:id`
- `POST /api/generate`
- `POST /api/generations/:id/clarification`
- `POST /api/generations/:id/clarification/select`
- `POST /api/generations/:id/clarification/regenerate`
- `POST /api/review/:id/submit-review`
- `POST /api/retry/:id`
- `DELETE /api/generations/:id`

使用工厂函数 `createGeneration({ status, currentReviewStage, ... })` 减少重复 Mock 数据。handler 内部通过参数化响应支持不同测试场景，不在测试文件里写死大量 JSON。

---

## 6. "UI 与设计稿一致" 的结构化断言策略

1. **文案完整性**：页面标题、按钮文案、提示信息必须与设计稿完全一致。
2. **元素存在性**：关键组件（Card、Badge、Button、Stepper、ChapterList 等）必须出现在正确的场景下。
3. **状态映射正确性**：`status` / `currentReviewStage` → 中文标签 / Badge 颜色类名映射正确。
4. **交互反馈正确性**：点击按钮后，Toast、路由跳转、按钮 loading/disabled 状态符合预期。
5. **布局结构**：主内容区、Header 的层级关系正确（如 GenerationLayout 包裹内容）。

---

## 7. 不在第一阶段的范围

- 管理员页面（`/admin/*`）
- 视觉回归 / 像素级对比
- 响应式断点测试
- 暗黑模式测试
