# AGENTS.md — Catena（纂）生产级研发宪法（给 Codex / Cursor）

你正在接管 **Catena（纂）** 及其发布层 **Aurea** 的生产级研发。开始修改任何文件前，必须先阅读 `docs/03_产品定义.md` 与 `docs/04_交互与视觉规范.md`。

## 1. 不可突破的产品边界（源自 03 产品定义）
- **唯一核心链路**：自由捕获 → 渐进组织与可追溯关联 → 同源内容转换 → 可阅读、可交互、可独立交付。
- **严禁范围膨胀**：
  - 不做通用手绘白板。**已批准例外：研究画布与矢量图版编辑**——矩形 / 椭圆 / 线段 / 箭头 / 文本 / SVG 插图 / 钢笔路径，支持锚点与贝塞尔手柄、矢量网络、布尔运算、复合路径、描边转填充、纯色/线性/径向渐变、SVG 导入导出、旋转与等比缩放、主组件-实例-模板（`src/components/canvas/DrawingStudio.tsx`、`src/engines/drawings.ts`、`src/engines/vector.ts`）。仅用于「研究图」、图版与画布标注；不得扩展为画笔/图案库、插画素材市场、原型/动效工具、多人协作设计工具。新增图形种类或矢量能力前必须先写进 `docs/03`（2026-12-12 决策：Figma/Illustrator 核心级）。
  - 不做全功能知识库（无多级文件树、双向链接图谱全局管理、PDF 全文标注器）。
  - 不做建站器或像素级排版编辑器（Aurea 仅保留 4 种预置表达块：阅读块、图文块、依据关系、双方案比较）。
  - **产品内零云端付费 AI API**：禁止引入任何 OpenAI/Anthropic/Gemini 运行时推理调用；AI 仅用于离线辅助研发。
  - **本地优先**：不引入账号登录、云端数据库、支付或实时多人协同。

## 2. 数据与安全铁律（不可妥协）
1. **单源真相（Single Source of Truth）**：
   - `Card` 拥有 `rev: CardRevision[]` 与 `currentRevisionId`。修改源卡正文时追加新修订并移动指针，**严禁覆盖首条原始捕获记录**。
   - 派生关系 `derived_from` 必须锚定来源卡的 `basedOnRevisionId`，并严禁形成有向环（DAG 不变量）。
   - Aurea 的 `ReportBlock` 仅持有 `refs: string[]`（卡片 ID）与表达层文案（`heading` / `caption` / `criterion` / `reason`），**不得复制卡片正文，不得反向覆盖卡片原文**。
2. **发布白名单与隐私铁律**：
   - 发布产物（HTML / 精选 JSON）必须由 `src/engines/compiler.ts` 按用户逐项批准的白名单从零构建。
   - **严禁**将 `private === true` 的卡片、未批准卡片、原始非图片文件附件或私有项目元数据写入任何发布文件。
   - **严禁**使用 `display: none` 或 CSS 隐藏私密内容；未批准内容绝对不能出现在源码字符串中。
   - 任何情况下，历史 `Release` 一旦冻结即不可变，工作区 `Undo/Redo` 绝不能撤销或篡改 `data.releases`。
3. **XSS 与离线安全**：
   - 所有用户输入文本必须严格 HTML 转义；外部链接仅允许 `http://` 或 `https://`；图片仅允许安全 MIME 类型。
   - 导出的独立 HTML 禁止引用任何外部 CDN、远程字体或外部脚本，必须支持浏览器离线 `file://` 直接打开。

## 3. 统一交互架构铁律
- 所有用户动作（快捷键、工具条、浮动上下文栏、右键菜单、右侧属性栏、命令面板）必须统一经由 `src/engines/actions.ts` 的 `ActionRegistry` 注册与分发。
- 禁止为快捷键和菜单按钮分别编写重复的业务逻辑。
- 选区状态必须经由 `src/engines/selection.ts` 保持互斥（`none | cards | edge | block | drawings | mixed`；后两态用于研究画布，仍只保留一类主选中）。
- 历史记录必须经由 `src/engines/history.ts` 的事务机制提交；连续文本输入与拖拽必须合并为单次可撤销事务。
- 作者复核（`src/engines/review.ts`）只读地汇总草稿与最近一次冻结发布；它写入的两个动作——标记说明已复核、重新锚定来源修订——必须走 `commit()`，不得直接改 project。

## 4. 编码与测试验收标准
- 技术栈锁定：Vite + React 19 + TypeScript (strict) + `@xyflow/react` + Dexie.js (IndexedDB) + Zustand + Immer + `fflate` + Vitest + Playwright。
- 每次完成一个 `CODEX_TASKS.md` 中的任务，必须运行并通过：
  1. `npm run typecheck`
  2. `npm test`
  3. `npm run build`
  4. 涉及 UI/核心链路时运行 `npx playwright test`
- 验证表述必须诚实区分：**代码实现完成 / 单元测试通过 / 真实浏览器 E2E 通过 / 真人用户验证通过**，不得混淆或伪造测试结果。
