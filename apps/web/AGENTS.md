<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

<!-- BEGIN:ui-design-workflow -->
## UI 设计与编码流程

任何涉及 UI 改动的需求，必须遵循以下流程：

1. **先更新设计稿**：在编写前端代码之前，必须先在 Pencil 中更新 `design.pen` 的设计稿。
2. **使用 Pencil MCP**：新增或修改 UI 设计稿时，通过 Pencil MCP 工具（`mcp__pencil__*`）操作 `design.pen`。
3. **设计稿 Review**：在 Pencil 中完成设计或修改后，依次调用以下 agent 对设计稿进行 review：
   - `Accessibility Auditor`
   - `UX Architect`
   - `UI Designer`
4. **Review 通过后再编码**：只有当上述三个 agent 的 review 都完成后，才能开始对应的前端编码实现。
<!-- END:ui-design-workflow -->
