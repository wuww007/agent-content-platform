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
