# 章节审核重新生成功能设计

## 背景

在章节内容审核（CHAPTER_REVIEW）阶段，管理员可能需要对当前章节提出修改意见并要求重新生成内容。现有系统的"重新生成"操作会删除章节的小节（sections）大纲并完全重新生成，粒度太粗。

本设计在现有架构内扩展该能力：在章节审核时支持**仅重新生成内容**（保留已有 sections 大纲），同时隐藏全局的"拒绝"和"重新生成课程"按钮。

## 方案概述

### 前端交互

在 `CHAPTER_REVIEW` 阶段，审核操作区域显示两个按钮：
- **通过**：进入下一章或下一阶段
- **重新生成内容**：要求保留当前章节大纲，仅重新生成各小节内容

"拒绝"按钮和原有的"重新生成"按钮在 `CHAPTER_REVIEW` 阶段不再显示。

点击"重新生成内容"时，审核意见为必填项。

### 后端处理

复用现有的 `ReviewAction.REGENERATE`。在 `CHAPTER_REVIEW` 阶段，`handleRegenerate` 统一按"保留大纲、仅重新生成内容"处理：

1. 清空当前章节的 `content`
2. **保留**当前章节的 `sections` 记录
3. 将所有 section 的 `content` 清空、`codeBlocks` 清空、`status` 重置为 `OUTLINED`
4. 将章节的 `aiGenerationStatus` 重置为 `GENERATING`
5. 在更新 generation 状态时，通过 checkpoint 机制将 `writingPhase` 设为 `expanding`，`currentSectionIndex` 重置为 `0`
6. generation 状态设为 `WRITING`
7. writer 节点恢复执行时，检测到已有 sections，直接进入 `expanding` 阶段重新展开内容

非 `CHAPTER_REVIEW` 阶段的 `REGENERATE` 行为完全保持不变。

### 数据流

```
管理员点击"重新生成内容"
    ↓
POST /api/admin/reviews/[id]/action
    body: { action: "REGENERATE", comment: "..." }
    ↓
更新 GenerationReview（action=REGENERATE）
    ↓
向队列投递 resume-generation job
    ↓
worker 恢复 LangGraph 执行，进入 humanReview 节点
    ↓
humanReview 调用 handleRegenerate
    ↓
CHAPTER_REVIEW 阶段：保留 sections，清空 section content，回到 WRITING/expanding
    ↓
writer 节点继续执行（从 expanding 开始）
```

## 修改范围

### 前端

- `apps/web/app/admin/reviews/[id]/page.tsx`
  - 条件渲染：`CHAPTER_REVIEW` 阶段只显示"通过"和"重新生成内容"两个按钮
  - 隐藏"拒绝"和原来的"重新生成"按钮

### API

- `apps/web/app/api/admin/reviews/[id]/action/route.ts`
  - 无需修改（继续使用 `REGENERATE` action）

### 后端 workflow

- `packages/shared/src/agents/nodes/human-review.ts`
  - 修改 `handleRegenerate` 的 `CHAPTER_REVIEW` 分支：保留 sections 记录，清空其内容，重置状态为 `OUTLINED`
  - 更新 checkpoint 状态：设置 `writingPhase` 为 `expanding`，`currentSectionIndex` 为 `0`

## 错误处理

- 如果当前章节没有 sections（理论上不应发生），降级为删除 sections 并从 outline 开始（现有行为）

## 兼容性

- 非 `CHAPTER_REVIEW` 阶段的 `REGENERATE` 行为保持不变
- 现有已处理的 `CHAPTER_REVIEW` 审核记录不受影响
