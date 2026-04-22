---
name: validate-changes
description: Use when finishing code changes, bug fixes, or features and needing comprehensive quality validation before considering the work complete
---

# 变更验证 (Validate Changes)

## Overview
在一段开发工作完成后执行完整的质量验证流程，确保修改正确、影响范围可控、测试覆盖充分。

## When to Use
- 手动调用 `/validate-changes` 进行代码质量把关
- 修复 bug 或添加新功能后，准备进入提交或合并前
- 完成一段较大的代码修改后，需要确认没有引入新问题

## Validation Flow

### 1. 影响范围分析
- 使用 Grep 搜索被修改的函数/类/常量是否在其他地方被使用
- 检查同类型的其他模块是否有相同问题
- 思考：这个修改是否需要同步修改相关文档、配置或其他子项目？
- **如需同步修改其他模块或文档，修复后重新分析影响范围，直到确认无遗漏**

### 2. 运行相关测试
- 根据修改的文件路径，定位相关测试文件
- 如果修改了 `apps/worker/src/foo.ts`，优先运行 `apps/worker/src/foo.test.ts` 或类似路径的测试
- 如果没有精确定位，运行对应子项目的测试命令
- **测试失败必须修复，修复后重新运行测试直到通过**

### 3. 代码 Review
- 部署一个独立的 Code Reviewer agent review 本次修改
- Review 要点：代码正确性、边界处理、性能影响、是否符合项目规范
- **如有问题，修复后重新申请 review，直到通过**

### 4. 复盘分析
- 部署一个独立的 agent 进行复盘，重点回答：
  - 这个 bug/修改的根本原因是什么？
  - 已有测试用例为什么没有发现这个问题？
  - 是否需要增加新的测试用例来防止回归？
  - 是否需要完善现有测试？
- 根据复盘结论，补充必要的测试用例
- **如有补充，重新运行相关测试直到通过**

### 5. 类型检查 [必做]
- **不可跳过**：在根目录运行 `npm run typecheck`（或项目对应包管理命令）
- **类型错误必须全部修复，修复后重新检测，直到没有任何类型错误**
- 类型检查作为最后一步，确保所有修改（包括为修复测试或 review 意见而做的改动）都不会引入新的类型问题

## Common Mistakes
- 跳过类型检查直接说"应该没问题"
- 只运行一个测试文件就认为足够
- Review 时忽略边界情况
- 不复盘，导致同类问题重复出现
