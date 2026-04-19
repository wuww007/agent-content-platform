<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

<!-- BEGIN:ui-design-workflow -->
## UI 设计与编码流程

### 区分场景

| 场景 | 是否需要更新设计稿并 Review | 操作 |
|---|---|---|
| **需求发生变动，且变动涉及 UI 调整** | 是 | 先修改设计稿，走 Review 流程，通过后再编码 |
| **按已有设计稿实现需求（无需求变动）** | 否 | 直接开始编码 |

### 设计稿目录结构

设计稿位于 `designs/` 目录下，按页面拆分：

| 文件 | 内容 |
|---|---|
| `00-design-system.pen` | 设计系统（颜色、字体、间距等） |
| `00-components.pen` | 公共组件库 |
| `01-home.pen` | 首页 |
| `02a-task-detail.pen` ~ `02i-failed.pen` | 任务流程各页面 |
| `03-admin-review-list.pen` ~ `03d-admin-exercise.pen` | 管理后台各页面 |

### 需求变动时的流程

当需求变动涉及 UI 调整，必须遵循以下流程：

1. **先更新设计稿**：在编写前端代码之前，必须先在 Pencil 中更新 `designs/` 目录下对应页面的 `.pen` 文件。
2. **使用 Pencil 工具**：新增或修改 UI 设计稿时，通过以下方式操作对应的 `designs/*.pen` 文件：
   - **首选 Pencil CLI**（`pencil --in <file> --out <file> --prompt "<描述>"`）：适合描述性改动，直接通过自然语言指令生成/修改设计
   - **备选 Pencil MCP**（`mcp__pencil__*`）：适合节点级精确读取/修改，或 CLI 无法满足的细粒度操作
3. **设计稿 Review**：在 Pencil 中完成设计或修改后，只调用与本次改动相关的 agent，并且**仅 review 本次改动涉及的页面或组件**（例如只改动了一个按钮，只需 review 该按钮所在的页面文件），不需要 review 整个设计稿的所有页面：
   - 涉及可访问性（如交互组件、表单、键盘导航）→ `Accessibility Auditor`
   - 涉及布局/结构/设计系统 → `UX Architect`
   - 涉及视觉样式/图标/配色 → `UI Designer`
4. **迭代直到通过**：如果 reviewer 提出修改意见，修复后必须针对**相关改动部分**重新申请 review，直到所有相关问题都解决通过为止。不得在未通过 review 的情况下继续编码。
5. **Review 通过后再编码**：只有当相关 agent 对改动范围的 review 都完成后，才能开始对应的前端编码实现。
<!-- END:ui-design-workflow -->
