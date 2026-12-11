# HANDOFF · Catena（纂）工程交接

> **给接手的 AI / 工程师**：你没有本项目的任何上下文，这份文档是全部起点。请先读完第 1–5 节再动代码。
>
> **2026-12-10 更新**：拖拽频闪**已结案**（用户确认不再复现，见 §9）；代码已推进到**第七轮「作者复核」**（见 `docs/INTERACTION_EXECUTION.md` 与 `docs/05_修复记录.md` §8–§9）。测试规模已变为 29 项单测 / 49 项 E2E，本文中的旧数字仅作历史参照。

---

## 1. 三十秒理解产品

**Catena（纂）** 是一个本地优先的「空间编纂 + 同源发布」工具，发布层叫 **Aurea**。

一句话：*一次积累，多种表达*。

核心闭环（也是唯一核心链路，不许扩展）：

```
自由捕获卡片（不强制分类）
  → 在画布上建立可追溯语义关系（来源于 / 支持 / 反驳 / 回应 / 一般关联）
  → 选中卡片投影成 Aurea 章节的表达块（活引用，不复制正文）
  → 逐项白名单审批 → 冻结成可离线双击打开的独立 HTML / 精选 JSON
```

三条不可违反的硬约束（来自 `AGENTS.md`，违反即视为 bug）：

1. **单源真相**：改卡片正文 = 追加 `CardRevision` 并移动 `current`，**绝不覆盖首条捕获**。
2. **隐私铁律**：发布产物由白名单从零构建；私人/未批准内容**不得以任何形式出现在发布源码字符串里**（禁止用 CSS 隐藏）。
3. **零云端 AI**：不引入任何运行时模型 API；数据全部在浏览器 IndexedDB。

---

## 2. 当前状态快照（2026-12-10）

| 项 | 值 |
| --- | --- |
| 仓库 | `https://github.com/LongMiki/Catena`（public，默认分支 `main`） |
| 线上 | `https://longmiki.github.io/Catena/`（GitHub Pages，**子路径部署**；只部署 `main`） |
| 当前分支 | `codex/research-figure-release`（比 `main` 多一个提交，且第七轮改动尚未提交） |
| 产品进度 | 六轮交互升级 + 第七轮作者复核已完成；下一阶段是**系统视觉重设计**（阶段 6） |
| 技术栈 | Vite 6 + React 19 + TS strict + `@xyflow/react` 12 + Dexie 4 + Zustand 5 + Immer + fflate + Vitest + Playwright |
| 规模 | `src/` 63 个文件、约 8500 行；单测 **34** 项（8 文件）；E2E **59** 项（14 文件） |
| 包管理 | `package-lock.json` 已提交，CI 用 `npm ci` |

---

## 3. 环境陷阱（先看这节，能省你几小时）

### 3.1 `pwsh` 秒退、没有任何输出 → 是沙箱，不是代码

在本项目所在机器上，DSH 的**默认文件沙箱**会让 `pwsh` 以 `0xC0000142`（DLL 初始化失败）立即退出，连 `echo hi` 都是空输出。解法：以 `danger-full-access` / 非沙箱模式运行命令（本会话的运行时已是该模式）。

**判据**：命令 `[exit code: 3221225794]` + 完全无输出 = 沙箱问题，不要怀疑 npm 或代码。

### 3.2 中文用户名路径

Python/ffmpeg 的路径经控制台编码后会变成乱码（`七海千秋` → `�ߺ�ǧ��`），导致 `& $ff ...` 找不到程序。**任何涉及非 ASCII 路径的外部程序调用，都放进 Python 内部用 `subprocess` 调**，不要经过 PowerShell 字符串。

### 3.3 没有 ffmpeg / Playwright 浏览器

- 机器上没有 Playwright 的 chromium 二进制（`ms-playwright` 目录不存在）。E2E 用本机 Edge：
  ```powershell
  $env:CATENA_CHROMIUM_EXECUTABLE = "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
  ```
- 需要处理视频时：`python -m pip install imageio-ffmpeg`，再用 `imageio_ffmpeg.get_ffmpeg_exe()` 取可执行文件路径。

### 3.4 网络：GitHub 要走本机代理

直连 `github.com:443` 会超时或被 reset（DNS 能解析也没用）。本机 IE 代理是 `127.0.0.1:7897`（Clash），但 **git / curl 不会自动使用系统代理**：

```powershell
git -c http.proxy=http://127.0.0.1:7897 fetch origin
git -c http.proxy=http://127.0.0.1:7897 push origin HEAD:main
```

读线上页面用 `Invoke-WebRequest -Proxy http://127.0.0.1:7897`。GitHub API 经该代理常返回 **403**（限流），所以 CI 状态以「线上产物是否变化 + 构建标记」判断，不要卡在 API 上。

### 3.5 长时间运行的 dev server 可能继续发旧 CSS

现象：改了 `workspace.css`，源码里有新规则，浏览器里没有；`curl http://127.0.0.1:5173/src/components/workspace/workspace.css` 也看不到。Vite 的 CSS transform 缓存偶尔不失效（本项目实测过一次，重启后恢复）。

判据：先 curl 该 CSS 模块确认服务端内容，再怀疑选择器。处理：停掉 `npm run dev` 重启；不要为了"让它生效"去改选择器或加 `!important`。

### 3.6 推送凭据

本机 Git Credential Manager 已存 github.com 凭据，配 `$env:GIT_TERMINAL_PROMPT='0'` 可静默 push（本项目已实测）。若凭据失效，用 classic PAT（scopes: repo + workflow）临时注入，**不要把 token 写进任何文件**，用完请用户吊销。

### 3.7 一条命令部署

```powershell
npm run deploy             # 干跑：探测可用代理、显示领先 origin/main 的提交数
npm run deploy -- --push   # 推送 → 等线上 bundle 变化 → 用真实 URL 跑 check-pages
```

脚本依次尝试 `HTTPS_PROXY`、`127.0.0.1:7897/7890/1080/10808/2080`，最后才试直连；找不到任何通路时以退出码 2 结束并提示开代理。它不会保存凭据。

---

## 4. 验收命令（每次改完必须全绿）

```powershell
$env:CATENA_CHROMIUM_EXECUTABLE = "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
npm run typecheck      # 期望 0 错误（tsconfig 开了 noUnusedLocals / noUnusedParameters）
npm test               # 期望 8 files / 34 tests 全绿
npm run build          # 期望 dist/ 产出
npx playwright test    # 期望 59 passed（dev server 由 playwright.config 自动拉起，含 axe 可访问性）
node scripts/check-pages-artifact.mjs   # 期望 "Verified Pages allowlist: 13 static files"
node scripts/check-design.mjs           # 期望 "Design gate passed"（反 AI 味规则，CI 同样执行）
npm run test:a11y                       # axe：画布 / Aurea / 发布页不得有 serious 或 critical
```

本地复验已部署站点（含 Manifest / SW scope / 离线启动 / 本地保存）：

```powershell
npm run test:pages -- https://longmiki.github.io/Catena/
```

同构预演 Pages 子路径（`vite preview` 会返回 `Vary: Origin`，因此这条同时测试了 SW 的 Vary 兼容）：

```powershell
npm run build
npx vite preview --base=/Catena/ --port 4173
npm run test:pages -- http://127.0.0.1:4173/Catena/
```

> 注意：`vite preview` 会**锁住 `node_modules`**，跑 `npm ci` 前必须先停掉它，否则 Windows 上会 `EPERM` 并破坏 `node_modules`。

---

## 5. 代码地图

```
src/
├── types/schema.ts            数据契约 + 运行时校验 validateProject（含 DAG 拓扑排序查环）
├── engines/                   纯逻辑，无 React
│   ├── selection.ts           互斥选区 none|cards|edge|block|drawings|mixed + reconcile
│   ├── history.ts             撤销栈（快照 Omit<Project,'releases'>，undo/redo 回填当前 releases）
│   ├── relations.ts           建/改/翻转关系、DAG 防环、重复边、isRevisionDrifted（按内容比较）
│   ├── references.ts          发布候选：direct/sources/drifted/blockers + 白名单 scope
│   ├── review.ts              作者复核：影响面 / 旧锚点 / 待复核说明 / V1→V2 公开范围 diff
│   ├── compiler.ts            发布编译：escapeHtml / URL 与图片白名单 / 四种块 HTML / 冻结 Release
│   ├── content.ts             正文格式识别：code / imageLink / link / markdown / text
│   ├── drawings.ts            图形契约 + staticSvg 白名单净化 + validScene 校验
│   ├── drawingGesture.ts      绘制端点约束与旋转框角点缩放几何
│   ├── researchFigure.ts      从已批准对象重绘研究图 PNG（不抓 DOM）
│   ├── integrity.ts           共享 CRC32（发布签名 + 备份完整性）
│   ├── publicationAssets.ts   获批图片 Blob → DataURL，带 assetId 缓存
│   ├── backup.ts              fflate ZIP + integrity.json + 路径白名单 + 大小上限
│   ├── projectFiles.ts        备份导出/恢复、新建项目、下载；assertStaticRelease（发布产物结构白名单）
│   └── actions.ts             ActionRegistry：唯一动作分发入口
├── db/dexie.ts                IndexedDB v2：projects / assets / releases（复合主键 [projectId+id]）
├── store/useCatenaStore.ts    约 1000 行：所有业务动作经 commit → Immer → history → persist
├── components/
│   ├── canvas/                画布（见 §7）+ DrawingStudio（图形/研究图）+ CardContent/MarkdownPreview
│   ├── sidebar/LeftSidebar    图层 / 组件库 / 章节大纲 / 材料库
│   ├── inspector/             右栏互斥面板 + 出处回查 / 引用去向 / 同源预览
│   ├── report/                Aurea 纸面编辑 + 四种表达块
│   ├── review/                作者复核面板（第七轮）
│   ├── publish/PublishPreview 公开范围审批 + 冻结 + 脱敏读者预览 iframe
│   ├── modals/                项目文件、归档确认
│   └── overlays/              命令面板、快捷键表、焦点管理
├── pwa/                       SW 注册 + 缓存策略（见 §12）
└── styles/tokens.css          设计 token（色 / 层级阴影 / 类型色 / 圆角）
```

**数据流一句话**：用户动作 → `ActionRegistry` → store 方法 → `commit(label, recipe)`（Immer + history + persist）→ React 重渲染。**画布拖拽是唯一的例外**，见 §7。

---

## 6. 硬约束速查（改代码前必读）

| 规则 | 位置 | 违反后果 |
| --- | --- | --- |
| 改正文必须追加修订，不覆盖 `rev[0]` | `store.updateCardBody` | 违反单源真相 |
| `derived_from` 不得成环 | `engines/relations.ts` + `validateProject` | 溯源断裂 |
| 发布只从白名单构建，私人卡硬阻断 | `engines/references.ts` + `compiler.ts` | 隐私事故 |
| 历史 `Release` 不可被 undo/redo 改 | `engines/history.ts` + `db/dexie.ts` mergeReleases | 交付语义崩塌 |
| 所有入口必须走 `ActionRegistry` | `engines/actions.ts` | 快捷键/菜单行为分叉 |
| 发布 HTML 只允许白名单标签/属性 | `projectFiles.ts: assertStaticRelease` | XSS / 产物污染 |
| 单文件附件 ≤ 3MB | `store.ATTACHMENT_LIMIT` | 存储爆掉 |

---

## 7. 画布实现现状（拖拽管线的细节，**这些注释是防踩坑的，别删**）

文件：`src/components/canvas/CatenaCanvas.tsx`（690 行）、`CatenaCardNode.tsx`、`SemanticEdge.tsx`、`edgeGeometry.ts`、`alignment.ts`、`canvas.css`

### 7.1 节点管线

- `makeNodes(project, editing, selected, visible)` → `baseNodes`（memo 于 project / editing / selection.cardIds / visible）。
- `nodes` 是**本地 state**，React Flow 处于**受控模式**：
  ```ts
  const onNodesChange = (changes) => {
    setNodes((cur) => applyNodeChanges(changes, cur));   // ← 必须应用位置变化
    ...同步 select 变化到 store...
  };
  ```
  **不要丢弃 position 变化**：受控模式下，正是这次回灌把卡片移动到鼠标位置。删掉它 → 卡片在拖拽中静止，松手才跳到终点（"拖拽空气"，见 §9.3）。
- `useLayoutEffect` 在 `!draggingRef.current` 时用 `baseNodes` 重建 `nodes`。必须是 layout effect，否则松手瞬间会画出一帧旧位置。

### 7.2 拖拽落点

`pointerdown`（capture，挂在 `.canvas-surface`）记录指针与当时的卡片位置到 `pressRef`；`commitDrag` 用「按下 → 松手」的完整位移重算落点：

```ts
const origin = pressRef.current ?? dragOrigin.current;
const delta = { x: (pointer.x - origin.x) / zoom, y: (pointer.y - origin.y) / zoom };
```

原因：React Flow 的拖拽滞后一次 React commit，最后一段增量不会进入 `node.position`。实测不加这段修正会**稳定少 19.5px**（拖 393.5 只走 374）。修正后误差 0。

`onNodeDragStart` 里也记一份 `dragOrigin`（用回调给的实时位置），因为 RF 的 start 回调发生在激活距离之后。

### 7.3 对齐参考线

`alignment.ts: computeGuides()` 比对其它卡片的左/中/右、上/中/下，阈值 `6 / zoom`。**参考线只在拖拽中显示，吸附只在松手时做**（`snapToGuides`）——拖拽中吸附会与 RF 的指针数学打架，产生一帧回跳（实测到过）。

`applyGuides` 只在 `vx/hy` 变化时才 setState，避免每帧重渲染。

### 7.4 连线

`edgeGeometry.ts` 按两卡中心相对位置选**朝向的边**，再取该边中点作为端点。`SemanticEdge` 用 `getSmoothStepPath`（正交，`borderRadius 14`），两卡几乎同高时改直连避免小折角。标签只在 `selected || hovered` 时渲染。

### 7.5 视觉层注意事项

- **不要给 `.canvas-card` 加 `backdrop-filter`**：其下方内容移动时 Chromium 会逐帧重新采样背景模糊。
- **不要给卡片内层加 `transform: translateZ(0)` / `backface-visibility`**：带圆角+阴影+`overflow:hidden` 的内层元素强制建层，本身是 GPU 闪烁来源。合成提示只加在拖拽中的**节点外层**（`.dragging`）。
- 拖拽态用更小的阴影（28px 模糊每帧重新栅格化）。
- 卡片正文用 `-webkit-line-clamp: 3` 截断，**不要**用 mask 渐隐（看起来像渲染错误）。

---

## 8. 本次会话做了什么（详细见 `docs/05_修复记录.md`）

### 8.1 代码审计与修复（§1–§4 of docs/05）

- **发布产物校验不再比对当前 CSS 常量**：改为冻结时写入 CRC32 签名 + 安全 CSS 白名单。此前改一个字样式，用户所有历史发布就"下载/恢复失败"。
- **Release 拆表**（Dexie v2，复合主键 `[projectId+id]`）：此前每次自动保存都重写全部历史 HTML。
- **SW 缓存保留 8 个版本**并回退匹配，修复旧标签页懒加载 chunk 404。
- **漂移判定改为按内容**：此前挂一张附图就会让所有派生卡显示"出处已更新"。
- 一批小 bug：重复关系污染撤销栈、toast 永不过期、发布预览每次勾选重读全部图片、`validateProject` 缺项。

### 8.2 CI 与 Pages（§5 of docs/05）

- 修复 `package-lock.json` 只记录 Windows 平台可选包的问题（`npm ci` 在任何 Linux runner 上必挂 `Invalid Version`）。
- 工作流：`npm ci` → typecheck → Vitest → build → Chromium E2E → **产物白名单校验（刻意放在 E2E 之后）** → 上传 `dist` → 部署 → 用真实 URL 复验。
- 构建标记 `__APP_BUILD__`（`vite.config.ts` 注入）+ 更新提示条（`skipWaiting`），解决"用户一直测旧包"。

### 8.3 画布重做（§6–§7 of docs/05）

- 节点管线重构、落点修正、对齐参考线、正交连线、浮动端点、卡片层级与 3 行截断、类型 token、顶栏/侧栏/属性栏/Aurea/发布页/覆层视觉统一。

---

## 9. 拖拽频闪（2026-12-10 结案）

> **结论**：用户已确认拖拽不再频闪，本条关闭。下文保留为**历史排查记录与回归护栏**——那些"已经试过并失败"的方向仍然不要重做。

### 9.1 用户的两次描述

1. "拖拽移动的时候卡片依然频闪"（早期）
2. "**整卡瞬移 / 消失**"（后来，更精确）

### 9.2 已经测到的客观数据（在本机 Chromium/Edge、DPR=1、1440×900）

| 测量方法 | 结果 |
| --- | --- |
| 120 次高速指针移动，逐帧 `getBoundingClientRect` | 单调，dx 只有 0 或 4，**无一次回退** |
| 按住不动连拍 8 帧（70ms 间隔），卡片裁剪区像素差 | **0.00%** |
| 拖拽中 `.canvas-card` 元素替换次数 / 宽高变化 | **0 / 0** |
| `transform` 写入序列（`attributeOldValue` 还原） | 通过合成器合并后仅数次，末尾出现 `614.7 → 614.0` 的**旧值回写** |

### 9.3 已经试过并**失败**的方案（不要重做）

| 尝试 | 结果 |
| --- | --- |
| 拖拽期间丢弃 `position` 变化 | **失败**：卡片不再跟随鼠标，松手才跳到终点（用户："拖拽空气"）。已回滚（`5fcc939`）。 |
| 拖拽中实时吸附 | **失败**：与 RF 指针数学冲突，出现 1 帧回跳。改为松手吸附。 |
| 给卡片内层加 `translateZ(0)` + `backface-visibility` | 已移除（疑似 GPU 闪烁源） |
| 去掉节点对象里的 `selected` | **失败**：RF 与 store 的选中态互相纠正，选中框会闪。已恢复（`5fcc939`）。 |

### 9.4 用户录屏分析（`D:\Videos\2026-12-06 19-44-16.mp4`，65 帧 @12fps，960×540）

- 绝大多数帧**完全静止**（相邻帧差异 0.01%），只有两次大变化。
- 变化集中在**一张卡片区域**（bbox 约 `(408,89)-(682,279)`）。
- 该区域内"接近强调色（朱砂红）的像素数"在帧间反复归零：`50 → 0 → 220 → 0 → 104 → 7 → 221`。
- **推论**：闪的是**边框 / 选中态**，不是位置抖动。**但**这份录屏很可能来自旧构建（见 §9.6），结论需在新构建上复核。

### 9.5 尚未排除的假设

1. **浏览器扩展干扰**：用户 console 里有 `content.js:202` / `content.js:225`（非本站脚本）。扩展注入的浮层/监听器会在元素移动时增加重绘。
2. **分数显示缩放（125% / 150%）**：亚像素重定位会放大一切重绘问题。本机测试是 DPR=1。
3. **选中态在 RF 与 store 之间的双重来源**：即使已恢复 `selected`，`onNodesChange` 里仍会把 select 变化回写 store，两者时序仍有理论风险。
4. **React 受控回灌本身**：每帧一次 `setNodes` → React 提交 → RF 重新应用 transform。这是标准用法，但在低端 GPU + 大阴影下可能表现为闪烁。

### 9.6 **必须先做的一步：让用户提供构建标记**

历史上出现过"用户窗口跑旧包、我在新包上测"的情况（Service Worker 不自动让位）。**任何新结论前先确认**：

- 顶栏右侧小字（形如 `v0.7.0·38ufb`）。
- 或 Console：`document.querySelector('.catena-build')?.textContent ?? '没有构建标记（旧版）'`
- 不是最新 → 关掉所有本站标签页再开（或点右下角"有新版本可用 · 立即刷新"）。

### 9.7 建议的排查顺序

1. **同一构建、同一机器**：普通窗口 vs InPrivate（InPrivate 默认禁用扩展）。这是区分"扩展"与"代码"最快的一步。
   - 普通闪 / InPrivate 不闪 → 扩展到问题，让用户二分禁用。
   - 两者都闪 → 继续第 2 步。
2. **抓选中态闪烁**：在页面里对目标卡片 `.canvas-card` 的 `class` 属性挂 `MutationObserver`，记录 `is-selected` 出现/消失的时间序列，同时记录 RF 节点 wrapper 的 `selected` class。若存在 `is-selected` 的反复增删，就是 §9.4 的机制，需要在 `onNodesChange` 里做「以 store 为准」的收敛。
3. **抓真实绘制**：用 CDP `Page.startScreencast` 以 `everyNthFrame: 1` 抓帧，逐帧比对**卡片裁剪区**（卡片尺寸固定，可直接按 rect 裁剪比较）。这能区分"位置跳"与"内容重绘"。
4. **DPR 复现**：Playwright `newPage({ deviceScaleFactor: 1.25 })` 重跑第 3 步；若此时出现差异，说明是亚像素重定位，方向是「拖拽期间不要改任何会影响布局的属性，只移动外层 transform」。
5. **兜底方案（成本高但确定）**：拖拽时渲染一个**跟随指针的克隆层**（Figma 式 drag ghost），真实节点保持不动，松手时提交并移除克隆。这样 React 完全不需要在拖拽中提交位置，能根除整类问题；代价是要处理克隆层与 RF viewport 的坐标换算和 z-order。

### 9.8 不要做的事

- 不要再删 `onNodesChange` 里的 position 应用（已证明会让拖拽冻结）。
- 不要在拖拽中吸附。
- 不要把 `selected` 从节点对象里拿掉。
- 不要在画布上的浮层用 `backdrop-filter`。

---

## 10. 已知产品缺口

- **系统视觉重设计（阶段 6）完成自动化部分**：审计、token、控件、混合值、空态、窄屏、200 卡性能、DPR、逐屏走查均已落地；模拟试用（08）与低端硬件压测（09）已记录。**真人作者与读者仍为 0**，低端真机未测。
- **作者复核面板**只有空态说明，没有引导；窄屏未逐档验证。
- **Aurea 的图文块 / 双方案比较块**在窄屏下排版未细调（`@container` 断点已有，但未逐档验证）。
- **命令面板**只做了基础样式，行高/分组未精修。
- **空态**：仅画布有空状态；Aurea 无块、发布无候选时只有一行灰字。
- **无「新建后引导」**：第一次进入只有示例项目，没有"从这里开始"的渐进引导。
- **真人验证未做**：`docs/03` §5.1 的 3–5 名真实作者对照与陌生读者盲测仍为 0（`docs/USER_TEST_RESULTS.md` 也这么写）。**不要声称这部分通过。**

---

## 11. 提交与发布惯例

1. 每次改动跑 §4 全套；E2E 必须 59/59。
2. 提交信息用 `type(scope): 摘要` + 正文说明**为什么**（本仓库历史即是范例）。
3. push 后 CI 会自动 部署 + 用真实 URL 复验；用 GitHub API 轮询 `actions/runs` 确认三个作业 success。
4. 更新 `docs/05_修复记录.md`（它是本项目的工程日志，按主题编号）。

---

## 12. 部署机制细节（改这里之前务必理解）

### 12.1 构建产物约束

- `vite.config.ts`：`base: './'`（子路径部署必需），`manualChunks` 三组，自定义插件在 `generateBundle` 里生成 `sw.js`（注入 `__CACHE_VERSION__` 与预缓存清单）。
- `scripts/check-pages-artifact.mjs` **白名单**：只允许 `index.html`、`sw.js`、`manifest.webmanifest`、`icons/*`、`assets/*.js|css`、`.nojekyll`。任何多余文件（测试下载、私有备份 ZIP）都会让 CI 失败。

### 12.2 Service Worker 策略

- 预缓存当前构建全部静态文件；`matchStored` 先查当前版本缓存，再回退到保留的最多 8 个旧版本。
- **必须用 `{ ignoreVary: true }`**：静态托管会返回 `Vary: Origin`，而 `<script type="module" crossorigin>` 带 `Origin`、预缓存请求不带，直接 `match()` 会不命中 → 离线白屏。
- `respondWith` **绝不能 reject**：失败时离线导航回落到缓存的 app shell，其它请求返回 504 响应。此前 reject 会让浏览器显示网络错误页（用户 console 里出现过）。

### 12.3 更新机制

- 不发 `skipWaiting` 自动接管；`register.ts` 每 5 分钟 + 每次 `visibilitychange` 检查更新，发现新版本弹「有新版本可用 · 立即刷新」，点击后 `SKIP_WAITING` + reload。

### 12.4 构建标记

`vite.config.ts` 的 `define.__APP_BUILD__` = `v0.7.0·<时间戳36进制>`，由 `App.tsx` 渲染在顶栏。**这是判断"用户是否在旧包上测试"的唯一可靠手段**，改动时不要删除。

---

## 13. 文件索引（最常改的十几个）

| 文件 | 作用 |
| --- | --- |
| `src/components/canvas/CatenaCanvas.tsx` | 画布主体：节点管线、拖拽落点、参考线、动作作用域、菜单、粘贴 |
| `src/components/canvas/CatenaCardNode.tsx` | 卡片渲染 + 内联编辑 + 底栏（出处回查/引用去向） |
| `src/components/canvas/SemanticEdge.tsx` | 连线：类型色、正交路径、悬停才显示标签 |
| `src/components/canvas/edgeGeometry.ts` | 浮动端点几何（选朝向的边、取中点） |
| `src/components/canvas/alignment.ts` | 对齐参考线计算 |
| `src/components/canvas/canvas.css` | 画布全部视觉与拖拽态 |
| `src/store/useCatenaStore.ts` | 全部业务动作与持久化编排 |
| `src/engines/compiler.ts` | 发布编译（HTML/JSON 从零构建） |
| `src/engines/references.ts` | 发布候选与白名单 scope |
| `src/engines/projectFiles.ts` | 备份、恢复、下载、发布产物结构校验 |
| `src/db/dexie.ts` | IndexedDB schema（v2）+ 并发写保护 |
| `src/pwa/service-worker.js` | 缓存策略（Vary、保留版本、不 reject） |
| `src/App.tsx` | 三视图切换、更新提示条、构建标记 |

---

## 14. 接手检查清单

- [ ] 读完 §1–§5，跑通 §4 的四条命令拿到全绿
- [ ] 确认线上构建标记 = 本地 HEAD 构建出来的标记
- [ ] 向用户索取：**构建标记**、**是否仍有"拖拽空气"**、**普通窗口 vs InPrivate 的闪烁对照**
- [ ] 按 §9.7 的顺序排查频闪；每次结论都先确认构建一致
- [ ] 若修复了频闪，更新 `docs/05` 并补一条回归测试（建议：拖拽过程中断言 `.canvas-card` 的 `is-selected` class 不变化）
