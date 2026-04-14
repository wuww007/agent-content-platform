---
name: commit-with-review
description: Use when the user requests to commit code changes with an automated code review before finalizing
---

# Commit with Review

## Overview
在提交代码前执行完整的代码审查和修复流程，确保提交质量合格后再创建 commit。

## When to Use
- 用户输入 `/commit-with-review` 或类似命令
- 用户明确表示"提交代码"、"commit"、"准备提交"并希望先 review
- 用户在大量修改后准备提交，需要确认变更正确性

## Workflow

### 1. 查看变更范围
运行以下命令了解待提交内容：
- `git status` — 查看 staged/unstaged 文件
- `git diff --staged` — 查看已暂存的变更（优先）
- `git diff` — 查看未暂存的变更（如果没有任何 staged 变更）

### 2. 代码审查
部署独立的 `Code Reviewer` agent 审查当前 diff。
Review 要点：
- 代码正确性与边界处理
- 是否有未处理的错误场景
- 测试覆盖是否充分
- 是否符合项目现有规范与风格

### 3. 修复与再审查
如果 reviewer 发现问题：
1. 在当前对话中修复问题
2. 将修复后的文件重新 `git add`
3. **返回步骤 2 重新运行 Code Reviewer**，直到没有新问题

### 4. 生成 Commit Message
审查通过后，基于变更内容撰写简洁的 commit message（1-2 句话，说明"为什么"改）。
参考项目近期 commit 风格（可运行 `git log --oneline -5`）。

### 5. 执行提交
- `git add <相关文件>`（如果还有未暂存的修改）
- `git commit -m "<message>"`

### 6. 可选推送
如果用户明确要求或当前分支已有远程追踪分支，执行 `git push`。

## Common Mistakes
- 跳过 review 直接执行 `git commit`
- 只 review 一次，修复后不复审
- 不区分 staged/unstaged，导致漏提交或多提交
- commit message 只描述"改了什么"而不说明"为什么"
