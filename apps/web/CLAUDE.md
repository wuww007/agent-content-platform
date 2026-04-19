@AGENTS.md

## Pencil 操作规则

- 任何 `mcp__pencil__*` 调用之前，必须先调用 `Skill('pencil-design-files')` 读取 skill 内容
- MCP 工具报错 "transport not connected" 后，切换为 `pencil` CLI
- CLI 路径：`pencil --in <file> --out <file> --prompt "<描述>"`

## UI 设计稿 Review 规则

- 每次 review UI 设计稿时，必须先调用 `Skill('ui-design-review')` 读取完整 review 流程
- 流程见 `.claude/skills/ui-design-review.md`
