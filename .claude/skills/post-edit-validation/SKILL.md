---
name: post-edit-validation
description: Use when code files have been modified and post-edit validation is needed
---

# 修改后验证 (Post-Edit Validation)

## Overview
每次修改代码后必须执行的完整验证流程，确保修改的正确性、影响范围可控、测试覆盖充分。

## When to Use
- 使用 Write 或 Edit 工具修改了任何代码文件后
- 修复 bug 或添加新功能后
- 被 PostToolUse hook 触发时

## Validation Flow

### 1. 类型检查
- 如果修改涉及 `apps/worker` 目录下的文件，运行 `cd apps/worker && npm run typecheck`（或项目对应包管理命令）
- 如果修改涉及 `packages/shared` 目录下的文件，运行 `cd packages/shared && npm run typecheck`
- 如果涉及其他有 typecheck 命令的子项目，同样运行
- **类型错误必须修复后才能继续**

### 2. 影响范围分析
- 使用 Grep 搜索被修改的函数/类/常量是否在其他地方被使用
- 检查同类型的其他模块是否有相同问题
- 思考：这个修改是否需要同步修改相关文档、配置或其他子项目？

### 3. 运行相关测试
- 根据修改的文件路径，定位相关测试文件
- 如果修改了 `apps/worker/src/foo.ts`，优先运行 `apps/worker/src/foo.test.ts` 或类似路径的测试
- 如果没有精确定位，运行对应子项目的测试命令
- **测试失败必须修复**

### 4. 代码 Review
- 部署一个独立的 Code Reviewer agent（subagent_type: Code Reviewer）review 本次修改
- Review 要点：代码正确性、边界处理、性能影响、是否符合项目规范
- 如果 reviewer 没有发现问题，**直接创建 commit**（用户已授权时）
- 如果有问题，修复后再 review

### 5. 复盘分析
- 部署一个独立的 agent 进行复盘，重点回答：
  - 这个 bug/修改的根本原因是什么？
  - 已有测试用例为什么没有发现这个问题？
  - 是否需要增加新的测试用例来防止回归？
  - 是否需要完善现有测试？
- 根据复盘结论，补充必要的测试用例

## Common Mistakes
- 跳过类型检查直接说"应该没问题"
- 只运行一个测试文件就认为足够
- Review 时忽略边界情况
- 不复盘，导致同类问题重复出现
