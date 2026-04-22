# 课程生成流程测试用例

## 前置条件

- PostgreSQL 运行中 (localhost:5432)
- Redis 运行中 (localhost:6379)
- MiniMax API 可用
- 开发服务器已启动 (`npm run dev`)

---

## 测试流程

### Step 1: 创建课程任务

**操作步骤：**
1. 访问 `http://localhost:3000/generations/new`
2. 在"技能描述"输入框中填写：`React Hooks 完整教程：学习 useState、useEffect、useContext 等核心 Hooks，掌握现代 React 状态管理和副作用处理`
3. 在"目标受众"输入框中填写：`有 JavaScript 基础的前端开发者`
4. 点击"开始生成"按钮

**预期结果：**
- 页面跳转到任务详情页 `/generations/{id}`
- 显示标题 "自动生成中..."
- 进度条显示 "研究中" 状态
- 状态 badge 显示 "创建 → 澄清 → 研究 → ..."

**验证点：**
- [ ] 数据库中创建了 TutorialGeneration 记录，status = 'RESEARCHING'
- [ ] Worker 收到任务并开始处理
- [ ] 页面正确显示加载状态

---

### Step 2: 需求澄清阶段

**触发条件：**
- Worker 的 `requirementClarification` 节点生成澄清问题后
- 数据库 `currentReviewStage = 'REQUIREMENT_CLARIFICATION'`

**页面显示：**
- 标题变为 "需求澄清"
- 显示澄清问题（如 "您希望教程的难度级别是？"）
- 包含单选按钮或文本输入

**人工操作：**
1. 查看问题
2. 选择/填写答案
3. 点击"提交答案"按钮

**预期结果：**
- 问题答案保存到数据库 `clarificationAnswers`
- 进入方案生成阶段
- 页面跳转到方案选择视图

**验证点：**
- [ ] `clarificationQuestions` 字段不为空
- [ ] `clarificationAnswers` 字段有用户回答
- [ ] `currentReviewStage` 更新为下一个阶段

---

### Step 3: 方案选择阶段

**触发条件：**
- Worker 生成多个教程方案后

**页面显示：**
- 标题变为 "选择教程方案"
- 显示多个方案卡片（每个包含标题、描述、学习目标等）
- 包含"选择"或"确认"按钮

**人工操作：**
1. 查看每个方案的内容
2. 选择一个最合适的方案
3. 点击"确认选择"按钮

**预期结果：**
- 选择的方案保存到 `selectedScheme`
- 进入研究阶段

**验证点：**
- [ ] `proposedSchemes` 包含多个方案
- [ ] `selectedScheme` 记录用户选择
- [ ] 状态变为 RESEARCHING

---

### Step 4: 研究审核阶段

**触发条件：**
- Worker 完成网络搜索，生成搜索结果

**页面显示：**
- 标题变为 "搜索结果审核"
- 显示搜索结果列表（来源网站、摘要、相关性评分）
- 包含"通过审核"和"重新生成"按钮

**人工操作：**
1. 查看搜索结果列表
2. 确认结果质量
3. 点击"通过审核"按钮

**预期结果：**
- `researchApproved = true`
- 进入规划阶段（生成大纲）

**验证点：**
- [ ] `SearchResult` 表有数据
- [ ] 用户审核后状态更新

---

### Step 5: 大纲审核阶段

**触发条件：**
- Worker 生成课程大纲（章节列表）

**页面显示：**
- 标题变为 "大纲审核"
- 显示章节列表（每个章节包含标题、描述、关键点、预估阅读时间）
- 包含"通过审核"和"编辑大纲"按钮

**人工操作：**
1. 查看生成的章节大纲
2. 确认结构是否合理
3. 可选：编辑或调整章节
4. 点击"通过审核"按钮

**预期结果：**
- `outlineApproved = true`
- 进入章节写作阶段

**验证点：**
- [ ] `Chapter` 表有章节记录
- [ ] 大纲结构完整

---

### Step 6: 章节审核阶段

**触发条件：**
- Worker 逐个生成章节内容

**页面显示：**
- 标题变为 "章节内容审核"
- 显示当前章节的详细内容（Markdown 格式）
- 包含"通过"、"重新生成"、"上一章"、"下一章"按钮
- 显示章节进度（如 "3/8 章节"）

**人工操作：**
1. 阅读章节内容
2. 检查内容质量、格式、代码示例
3. 点击"通过"进入下一章，或"重新生成"要求修改
4. 重复直到所有章节审核完成

**预期结果：**
- 每个章节内容保存到数据库
- `chaptersApproved = true`
- 进入习题生成阶段

**验证点：**
- [ ] 每个章节的 `content` 字段有内容
- [ ] 所有章节内容正确显示

---

### Step 7: 习题审核阶段

**触发条件：**
- Worker 生成练习题

**页面显示：**
- 标题变为 "练习题审核"
- 显示生成的练习题列表（选择题、编程题等）
- 包含"通过审核"和"重新生成"按钮

**人工操作：**
1. 查看练习题
2. 检查题目质量和答案正确性
3. 点击"通过审核"

**预期结果：**
- `exercisesApproved = true`
- 进入完成阶段

**验证点：**
- [ ] `Exercise` 表有练习题记录
- [ ] 题型和数量合理

---

### Step 8: 任务完成

**触发条件：**
- 所有审核阶段完成

**页面显示：**
- 标题变为 "课程生成完成"
- 显示成功提示
- 可能包含"查看课程"按钮

**验证点：**
- [ ] `status = 'APPROVED'` 或 `'COMPLETED'`
- [ ] 所有章节内容完整
- [ ] 课程可以正常访问

---

## 异常情况处理

### API 过载 (529 错误)
- **表现**：页面显示错误信息 "生成的课程主题太短或为空"
- **处理**：等待 API 恢复后点击"重试生成"

### 网络错误
- **表现**：页面显示 "网络错误"
- **处理**：检查网络连接，重新提交

### Worker 未运行
- **表现**：创建任务时返回 503 错误
- **处理**：启动 Worker 服务

---

## 测试数据

```sql
-- 查看当前任务状态
SELECT id, topic, status, "currentReviewStage", "createdAt"
FROM "TutorialGeneration"
ORDER BY "createdAt" DESC LIMIT 10;

-- 查看章节内容
SELECT c.id, c.title, c."order"
FROM "Chapter" c
JOIN "TutorialGeneration" t ON c."generationId" = t.id
WHERE t.id = '<generation_id>';

-- 查看搜索结果
SELECT id, title, url, "relevanceScore"
FROM "SearchResult"
WHERE "generationId" = '<generation_id>';
```

---

## 快速操作命令

```bash
# 启动开发服务器
npm run dev

# 查看 Worker 日志
cd apps/worker && npm run dev

# 清理测试数据
npm run db:clear
```
