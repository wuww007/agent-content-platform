---
name: ui-design-verification
description: Use when the user wants to verify that apps/web frontend pages match the design spec in design.pen
---

# UI 设计稿核对

## Overview

通过对比 `design.pen` 中的设计稿文本与实际页面的 DOM 文本，逐页检查前端实现是否包含设计稿定义的元素和文本。发现差异后，自动分类并 dispatch 对应的 reviewer agent，根据反馈修复代码，再重新核对，形成闭环。**此过程不修改已有的 e2e 测试代码和 baseline。**

核心原则：
1. **所有重逻辑都封装在 `apps/web/e2e/scripts/audit-design.ts` 脚本中**，agent 只负责运行脚本、提取设计稿文本、做对比。
2. **发现差异后必须进入 review→修复→再核对循环**，直到通过或用户明确叫停。
3. **不是所有缺失都要修**：mock 数据差异、设计稿占位文本等需在报告中注明，不作为代码修改依据。

## When to Use

- 用户说"核对设计稿"
- 用户说"检查 UI 实现"
- 用户说"对比页面有没有正确实现"
- 开发中期需要确认各页面状态是否对齐设计稿

## Execution Steps

### Step 1: 提取实际页面的 DOM 文本

运行已封装的脚本：

```bash
cd apps/web && DATABASE_URL="postgresql://user:password@localhost:5432/ai_tutorial" npx tsx e2e/scripts/audit-design.ts
```

脚本会自动完成：
- 启动浏览器，按预定义的路由表访问全部 15 个页面
- 对客户端页面自动做 API mock
- 对管理端页面自动做 DB seed / cleanup
- 提取每页可见文本，输出到 `e2e/audit-data/dom-texts.json`

**如果脚本运行失败，先修复脚本问题，再进入下一步。**

### Step 2: 提取设计稿中的文本

使用 `mcp__pencil__batch_get` 读取 `design.pen`：

1. 先读取顶层 frames，获取页面列表（`type: "frame"`，通常是 `01 - 首页` 等）
2. 对每个页面 frame，用 `readDepth: 5~6` 读取完整子树
3. 遍历子树，收集所有 `type: "text"` 节点的 `content`
4. 忽略纯装饰性节点（`rectangle`、`ellipse`、`line` 等）

将每个页面的文本整理为列表。

### Step 3: 对比并生成报告

将设计稿文本列表与 `dom-texts.json` 中的实际页面文本进行对比：

#### 匹配规则
- **精确匹配** → 标记为 ✅ 已实现
- **部分匹配**（如设计稿为"新建任务"，DOM 中为"新 建 任 务"）→ 标记为 ⚠️ 差异
- **未找到** → 标记为 ❌ 缺失

#### 输出格式

为每个页面生成 Markdown 报告：

```markdown
### 01 - 首页 / (`/`)
- ✅ 已匹配 (12/15)
  - "AI 课程生成平台"
  - "新建任务"
- ⚠️ 部分匹配 (1)
  - 设计稿: "管理后台" → DOM: "管理后台 "（末尾空格）
- ❌ 缺失 (2)
  - "Worker 运行中 (2个)" — 未在 DOM 中找到
  - "React 前端开发实战课程" — 列表项文本未渲染（mock 数据不同）
```

### Step 4: 差异分类与自动 Review

对标记为 ❌ 缺失 或 ⚠️ 差异 的项目，按以下规则分类并 dispatch reviewer：

| 差异类型 | 判断标准 | Reviewer Agent |
|---|---|---|
| **布局/结构/设计系统** | 容器缺失、元素层级错误、间距/对齐问题、页面整体框架不对 | `UX Architect` |
| **视觉样式/图标/配色** | 颜色不对、字体大小/粗细不对、图标缺失、圆角/阴影不一致 | `UI Designer` |
| **可访问性/交互组件** | 按钮不是 `<button>`、表单无 label、键盘导航缺失、ARIA 角色错误 | `Accessibility Auditor` |
| **纯文本/文案** | 文案不同、mock 数据差异、空格/标点差异 | **无需 reviewer**，直接判断是否为 mock 问题或需要修改代码 |

**Dispatch 规则：**
- 若一页同时有多种差异，可同时并行 dispatch 多个 reviewer（每个 reviewer 只负责自己领域的差异）。
- reviewer 的 prompt 必须包含：
  - 该页面的设计稿节点 JSON（或关键子树）
  - DOM 提取结果
  - 具体差异列表
  - 要求 reviewer 只关注自己领域的差异，给出明确的修复建议

### Step 5: 修复与再核对

1. **汇总 reviewer 反馈**，提取所有需要修改的项
2. **修改前端代码**，优先修复 Critical / Important 问题
3. **重新运行 Step 1 的脚本**，生成新的 DOM 数据
4. **重新对比**，验证已修复的差异是否消失
5. **如果仍有未解决的差异**，返回 Step 4 重新 review

**迭代终止条件（满足任意一条即可停止）：**
- 所有 ❌ 缺失 和 ⚠️ 差异 都已解决
- 剩余差异经判断为 mock 数据不同、设计稿占位文本、或用户明确说明"不需要对齐"
- reviewer 连续两轮反馈相同且无法进一步修复（需向用户说明情况并请求决策）

### Step 6: 清理（可选）

核对完成后，删除 `e2e/audit-data/` 临时目录，并询问用户是否保留。

## Red Flags — STOP and Re-read

- **不要**覆盖或修改 `e2e/specs/*.spec.ts` 已有的 baseline 截图
- **不要**在 skill 里重写 `audit-design.ts` 已有的路由/mock/seed 逻辑
- **不要**跳过脚本运行直接凭空推测 DOM 内容
- **不要**在设计稿对比中把装饰性图形当作功能元素去检查
- **不要**因为"差异很多"就跳过 reviewer 直接批量改代码，必须按领域分类 review
- 某些设计稿文本因 mock 数据不同而在实际页面中显示为其他内容，这不一定是实现缺失，需在报告中注明原因

## Common Rationalizations

| 借口 | 事实 |
|---|---|
| "我直接看代码就知道有没有实现" | 代码存在 ≠ 页面渲染出来，必须以脚本提取的 DOM 为准 |
| "这个页面很简单不用跑脚本" | 简单页面也可能有隐藏/条件渲染，跑脚本才可靠 |
| "设计稿文本和 DOM 差一点没关系" | 差异可能是文案未同步或空格问题，需在报告中标注 |
| "差异太多，直接改就行不用 review" | 批量修改容易引入新问题，必须按领域 review 后再改 |
| "reviewer 已经看过了，不用再核对" | 修改后必须重新运行脚本验证，不能假设修复成功 |

## Reference Files

- `design.pen` → 设计稿源文件
- `apps/web/e2e/scripts/audit-design.ts` → DOM 提取脚本（已封装所有页面访问和 mock 逻辑）
- `apps/web/e2e/audit-data/dom-texts.json` → 脚本输出（实际页面文本）
- `apps/web/e2e/utils/mock-api.ts` → API mock 工具（已被脚本引用）
- `apps/web/e2e/utils/db-seed.ts` → 管理端数据 seed（已被脚本引用）
