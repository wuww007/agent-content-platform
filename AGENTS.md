<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

<!-- BEGIN:ui-design-workflow -->
## UI 设计与编码流程

任何涉及 UI 改动的需求，必须遵循以下流程：

1. **先更新设计稿**：在编写前端代码之前，必须先在 Pencil 中更新 `design.pen` 的设计稿。
2. **使用 Pencil MCP**：新增或修改 UI 设计稿时，通过 Pencil MCP 工具（`mcp__pencil__*`）操作 `design.pen`。
3. **设计稿 Review**：在 Pencil 中完成设计或修改后，只调用与本次改动相关的 agent，并且**仅 review 本次改动涉及的页面或组件**（例如只改动了一个按钮，只需 review 该按钮所在的页面），不需要 review 整个设计稿的所有页面：
   - 涉及可访问性（如交互组件、表单、键盘导航）→ `Accessibility Auditor`
   - 涉及布局/结构/设计系统 → `UX Architect`
   - 涉及视觉样式/图标/配色 → `UI Designer`
4. **迭代直到通过**：如果 reviewer 提出修改意见，修复后必须针对**相关改动部分**重新申请 review，直到所有相关问题都解决通过为止。不得在未通过 review 的情况下继续编码。
5. **Review 通过后再编码**：只有当相关 agent 对改动范围的 review 都完成后，才能开始对应的前端编码实现。
<!-- END:ui-design-workflow -->
