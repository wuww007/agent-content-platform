---
name: ui-design-review
description: Use when reviewing UI design files in Pencil, follows the complete review workflow
---

# UI 设计稿 Review 流程

每次对 UI 设计稿进行 review 时，必须完整执行以下步骤。

---

## 第一步：读取规范文件

在开始任何 review 之前，先读取两个规范文件作为比对基准：

1. `designs/00-design-system.pen` — 设计规范（颜色、字体、间距、圆角、阴影）
2. `designs/00-components.pen` — 组件库（19 个可复用组件）

使用 `pencil --in <file> --out <file>` 打开文件，这两个文件的组件以普通 frame 形式组织（不是 reusable 节点）。用 `mcp__pencil__batch_get` 的 `parentId` 逐步探索节点树：
- 先调用 `mcp__pencil__get_editor_state()` 确认当前打开的文件和顶层节点 ID
- 再用 `batch_get({ parentId: "<顶层节点ID>", readDepth: 3 })` 向下探索

---

## 第二步：导出截图

由于 `mcp__pencil__get_screenshot` 返回的截图路径在 Claude Code 内无法访问，**必须使用 Pencil CLI 导出**：

```bash
pencil --in <file> --out <file> \
  --export ~/Desktop/<file>-review.png --export-scale 2
```

- `--in` 指定源文件，`--out` 指定输出文件（可以是同一路径覆盖保存）
- 导出到 `~/Desktop/` 方便用户在桌面查看

导出后立即用 `Read` 工具读取图片进行视觉分析。review 完成后必须清理（见第五步）。

---

## 第三步：审查内容

1. **规范一致性**：颜色、字体、间距、圆角、阴影是否与设计规范一致
2. **组件复用**：是否复用了 `00-components.pen` 中的已有组件（避免重复造组件）
3. **WCAG 对比度**：正文文字与背景对比度 ≥ 4.5:1，大文本/图标 ≥ 3:1
4. **视觉细节**：
   - 边框颜色是否统一
   - 图标是否使用正规 icon font（如 lucide）而非 Unicode 字符
   - 内边距是否一致（如卡片 padding、按钮内边距）
   - 标题是否有足够边距
   - 各区块之间间距是否合理
5. **布局问题**：元素是否贴边、是否缺失间距

---

## 第四步：修复问题

直接调用 Pencil MCP 工具修复发现的问题，完成后再次用 `pencil --export` 导出截图验证。

---

## 第五步：清理垃圾文件

Review 完成后，**立即删除所有导出的截图**：

```bash
rm -f ~/Desktop/00-design-system-review.png ~/Desktop/00-components-review.png \
       ~/Desktop/02e-chapter-review-v*.png ~/Desktop/02e-chapter-review-export.png
```

> ⚠️ 使用精确文件名，不用 glob pattern，避免误删其他文件。

不要依赖用户清理，每次 review 完成后主动清理。

---

## 经验教训：Review 陷阱与通用原则

基于实际 review 中反复踩坑的经验，以下问题**第一次 review 极易遗漏**，且往往导致**多次修改才能修复**。

### 原则一：截图看不出的问题，必须用代码扫描

视觉检查（截图对比）只能发现颜色偏差、间距异常、对齐问题。**以下问题截图完全看不出来，必须通过遍历节点属性扫描：**

| 问题类型 | 截图表现 | 实际根因 | 扫描方法 |
|---------|---------|---------|---------|
| `fontWeight="normal"` | 看起来就是普通字重 | 应使用 `"400"` | 遍历所有 text 节点检查 fontWeight |
| `layout` 缺失 | 元素贴边或重叠 | frame 无 layout 方向 | 遍历所有有子元素的 frame |
| `layout="none"` | padding 看似已设置但无效 | `"none"` 会禁用自动布局 | 检查 layout 值 |
| 深嵌套子组件属性错误 | 外层看起来正常 | 内层 badge/输入框等属性不对 | 由内向外的递归扫描 |

### 原则二：属性依赖关系 — "改了没效果" 的诊断信号

**`padding` 生效的前提：**
- frame 必须有 `layout`（`horizontal` 或 `vertical`）
- `layout="none"` + `padding=X` → padding 完全不生效
- **诊断信号**：加了 padding 但导出截图没变化 → 立即检查 layout

**`alignItems`/`justifyContent` 生效的前提：**
- 必须有 `layout`（非 `"none"`）
- 仅当子元素需要居中对齐时才需要设置

**阴影/效果生效的前提：**
- 检查 `effect` 属性是否存在，而非仅看 `dropShadow`

### 原则三：由内向外扫描，不要只关注顶层

第一次 review 容易只检查顶层组件（如 Card、Button），忽略内部嵌套的子组件：
- 卡片内部的 badge、输入框、按钮
- 表单内部的 label、helper text
- 导航内部的 breadcrumb item、stepper node

**正确顺序：** 递归遍历整棵树，从最底层叶子节点开始检查，再到父容器。

### 原则四：批量修改后的遗漏

对同类组件做批量替换时（如把所有 `"normal"` 改为 `"400"`），容易遗漏：
- 嵌套在其他组件内部的同类元素
- 没有 `name` 属性的匿名节点
- 新增节点（上次 review 后新增的）

**避免方法：** 每次修改后重新运行完整扫描脚本，不要假设"同类都已修复"。

### 原则五：规范值的越界检查

设计系统定义了离散值集合，**任何不在集合中的值都是问题**：

| 属性 | 规范值 | 常见越界值 |
|------|--------|-----------|
| fontSize | 12, 14, 16, 18, 24, 32 | 11, 13, 28 |
| fontWeight | "400", "500", "600", "700" | "normal", "bold" |
| cornerRadius | 0, 4, 8, 12, 16, "full" | 6, 11, 14 |
| layout | "horizontal", "vertical" | "none", 缺失 |

**扫描方法：** 用集合比对，不在规范值集合中的直接标记为问题。

### 原则六：语义色扩展

组件中使用的语义色变体（如轻量背景色 + 深色文字色）如果不在 design system 中定义，后续页面容易发散。**每次发现新的语义色组合，应同步添加到 `00-design-system.pen` 的 SemanticColors 区域。**

### 扫描清单（review 时逐项执行）

```
□ 所有 fill/stroke 颜色在 design system 中定义
□ fontWeight 无 "normal"/"bold"，全为数值
□ fontSize 在规范离散值集合中
□ cornerRadius 在规范离散值集合中
□ 所有有子元素的 frame 有 layout（非 "none"）
□ 需要居中对齐的元素有 alignItems + justifyContent
□ 输入框/字段有 padding 且 layout≠"none"
□ 垂直 padding 不为 0（避免元素过扁）
□ 无 Unicode 字符作为图标
□ WCAG 对比度达标（正文 ≥ 4.5:1）
□ 由内向外递归扫描，不遗漏嵌套子组件
□ 批量修改后重新完整扫描验证
```
