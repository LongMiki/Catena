# Catena（纂）Codex 分步施工任务单

> 使用方式：解压 `catena-starter.zip` 后，先在本地终端执行 `npm install && npm test` 确认核心引擎单元测试全绿。随后按顺序将下面每个 Task 的提示词复制给 Codex / Cursor 执行。每完成一个 Task 必须跑通对应的验收命令再进入下一个。

---

## 环境初始化（你手动执行一次）
```bash
npm install
npm run typecheck
npm test
npm run dev
```
确认浏览器打开后能看到 Catena V0.7 骨架壳层且无控制台报错。

---

## Task 1：接入 React Flow 自由画布与空间交互
**喂给 Codex 的提示词：**
> 阅读 `AGENTS.md`、`docs/04_交互与视觉规范.md` 和 `docs/reference/04_交互原型_v0.6_重构参考.html`。
> 在 `src/components/canvas/` 下基于 `@xyflow/react` 实现 Catena 自由画布视图：
> 1. 自定义 `CatenaCardNode`：支持 10 类卡片视觉区分（遵循 `src/styles/tokens.css` 纸感编辑视觉）、私人虚线边框与锁图标、底部「出处回查（含源卡已更新漂移徽章）」与「引用去向」按钮、双击原地内联编辑（含 `Alt+E` 与底部「摘取选段」按钮）。
> 2. 自定义 `SemanticEdge`：展示 5 类语义关系配色与虚实线样式（`challenges` 虚线），点击选中边进入右侧关系属性栏。
> 3. 支持自由分组容器（`Group`）、拖拽创建连线、空白双击捕获、Shift 多选框选、缩放适配与聚焦选区关联（`F` 键）。
> 4. 所有工具条、浮动上下文栏与右键菜单必须全部通过 `src/engines/actions.ts` 的 `ActionRegistry` 分发，严禁绕过。
> 完成后运行 `npm run typecheck && npm test && npm run build`。

**验收标准**：画布拖拽/缩放流畅，双击空白可新建并内联编辑，选中文本按 `Alt+E` 可摘取为带 `derived_from` 修订锚定的资料卡，连线循环会被拦截。

---

## Task 2：实现左右侧栏与上下文属性检查器
**喂给 Codex 的提示词：**
> 阅读 `docs/04_交互与视觉规范.md` 与 `src/store/useCatenaStore.ts`。
> 实现：
> 1. `src/components/sidebar/LeftSidebar.tsx`：画布模式支持「图层（含分组折叠、搜索、归档恢复）」与「组件库（支持点击添加与拖拽落点）」；Aurea 模式支持「章节大纲」与「可引用材料库（拖拽或点击加入章节）」。
> 2. `src/components/inspector/RightInspector.tsx`：严格依据 `SelectionEngine.kind` 渲染 4 种互斥面板（画布总览 / 单卡与多卡属性 / 语义关系属性 / Aurea 文档与表达块属性）。
> 3. 实现 `TracePeekPanel`（出处脉络回查，保留历史修订快照对比）与 `UsedPeekPanel`（表达去向跳转）以及 `ProjectionPanel`（同源表达实时预览与加入章节）。
> 4. 所有表单输入必须使用 `HistoryEngine` 合并事务，失焦提交；图片与附件上传通过 `src/db/dexie.ts` 存入真实 Blob，单文件超 3MB 给出明确提示。
> 完成后运行 `npm run typecheck && npm test && npm run build`。

---

## Task 3：实现 Aurea 成果编辑视图与同源表达块
**喂给 Codex 的提示词：**
> 阅读 `docs/03_产品定义.md` §3.3、§4 与 `docs/04_交互与视觉规范.md`。
> 在 `src/components/report/` 实现 Aurea 成果草稿编辑器：
> 1. 纸感阅读编辑区：支持文档标题、导语、章节标题、表达块读者说明的就地编辑（与右侧属性栏双向同步，且不修改原卡正文）。
> 2. 完整实现 4 种预置表达块：`ReadingBlock`（阅读块）、`ImageBlock`（图文块）、`EvidenceBlock`（左主判断 + 右 `derived_from` / `supports` / `challenges` 分支证据图，含修订漂移提示）、`CompareBlock`（双方案并排、共同评价准则、暂定选中态、逐项评价与总理由）。
> 3. 支持章节内块上下排序、跨章节移动、移除块（保留原卡）、调整引用对象选择器（支持过滤搜索）、以及点击「原卡」精准跳回画布并居中聚焦。
> 4. 验证：在画布修改源卡正文后，切换回 Aurea 草稿所有活引用立即同步。
> 完成后运行 `npm run typecheck && npm test && npm run build`。

---

## Task 4：实现发布治理预览、冻结快照与私有 ZIP 备份恢复
**喂给 Codex 的提示词：**
> 阅读 `src/engines/references.ts`、`src/engines/compiler.ts`、`src/engines/backup.ts`。
> 实现：
> 1. `src/components/publish/PublishPreview.tsx`：展示逐项公开范围审批清单（必选正文、可选依据、源卡已更新时的旧修订单独授权），私人对象与已归档/缺失对象显式禁用并阻断发布按钮；底部实时渲染脱敏后的读者预览。
> 2. 确认冻结后调用 `compileFrozenRelease()` 生成不可变 `Release`（同时把图片 Blob 安全转为 DataURL 内联进独立 HTML），存入 Dexie，同步保护 `HistoryEngine` 历史栈不被撤销，提供 HTML 与精选 JSON 下载。
> 3. `src/components/modals/ProjectFilesModal.tsx`：提供「下载完整私有备份 ZIP（显著警示含私人内容）」「导入备份校验与恢复」「发布历史列表」「新建空白项目 / 恢复示例项目」。
> 4. 本地自动保存状态指示器：展示「已保存 / 保存中 / 存储异常（附应急导出按钮）」。
> 完成后运行 `npm run typecheck && npm test && npm run build`。

---

## Task 5：补全快捷键面板、命令面板与无障碍焦点管理
**喂给 Codex 的提示词：**
> 阅读 `src/engines/actions.ts` 与 `docs/04_交互与视觉规范.md`。
> 实现：
> 1. `src/components/overlays/CommandPalette.tsx`（`⌘/Ctrl + /` 或 `⌘/Ctrl + K` 唤起，支持中文/英文 ID 模糊搜索、上下键选择、不可用命令置灰）。
> 2. `src/components/overlays/ShortcutModal.tsx`（`?` 键唤起，直接由 `ACTION_REGISTRY` 动态分组渲染）。
> 3. 全面审计焦点与边界情况：输入框/内联编辑/弹窗打开时单键快捷键绝不误触发；`Esc` 按优先级逐层关闭弹窗 → 命令面板 → 右键菜单 → 退出编辑 → 清空选区；窄屏（≤740px）支持读者页清晰阅读。
> 完成后运行 `npm run typecheck && npm test && npm run build`。

---

## Task 6：运行 Playwright 全链路 E2E 测试与生产部署准备
**喂给 Codex 的提示词：**
> 阅读 `tests/e2e/core-loop.spec.ts` 与 `docs/03_产品定义.md` §5.1。
> 1. 补全页面中关键交互元素的 `data-testid`，使 `tests/e2e/core-loop.spec.ts` 完整覆盖：捕获材料 → 摘取选段 → 派生洞察 → 建立语义关系 → 转换表达 → 更新源卡验证活引用同步 → 预览确认私人对象拦截 → 导出独立 HTML 与 JSON → 在断网环境下通过真实浏览器打开导出 HTML 验证离线可读与折叠交互 → 验证 `PRIVATE-TEST` 零泄露 → 导出并导入 ZIP 备份恢复。
> 2. 运行 `npx playwright test`，修复所有发现的真实浏览器交互 Bug 直到全部通过。
> 3. 添加 `manifest.webmanifest` 与基础 PWA 配置，验证 `npm run build` 产出的 `dist/` 可直接静态部署到 Cloudflare Pages / Netlify / GitHub Pages。
