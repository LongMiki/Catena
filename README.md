# Catena（纂）

![Catena 品牌横版](./brand/readme-banner.png)

> **一次积累，多种表达** — 面向研究驱动型设计与创作的本地优先空间编纂与同源发布工具。

**在线体验**：<https://longmiki.github.io/Catena/>（GitHub Pages，`/<repo>/` 子路径部署，PWA 可离线重开）

## 从首页开始

无需账号。打开本地新手项目「第一份研究」完成捕获、转换和冻结。项目保存在当前浏览器和站点中，清除站点数据或更换设备前请下载完整私有 ZIP，勿公开上传。

研究助手默认在本机摘录。使用自定义 Chat Completions 接口时，先核对地址与模型。测试连接仅发送固定语句，确认发送才会提交所列材料和指令。第三方服务可能计费和留存数据。使用受限密钥，模型结论需人工核实。

## 下载与安装（v2.3.0）

| 平台 | 方式 |
| --- | --- |
| Windows x64 桌面 | [下载 v2.3.0 安装包](https://github.com/LongMiki/Catena/releases/download/v2.3.0/catena-v2.3.0-windows-x64-setup.exe)，需要 WebView2。当前未签名，请核对同页 SHA256SUMS.txt。 |
| Windows / macOS / Linux | Chrome / Edge 打开在线地址 → 地址栏「安装」图标或菜单 →「安装 Catena」 |
| Android | Chrome 菜单 →「安装应用」/「添加到主屏幕」 |
| iOS / iPadOS | Safari 分享 →「添加到主屏幕」 |
| 任意平台（离线包） | [Releases](https://github.com/LongMiki/Catena/releases) 下载 `catena-v2.3.0-web.zip`，解压后 `npx serve` 或 `python -m http.server` 打开 |
| 任意平台（源码） | `git clone` → `npm ci` → `npm run build` → 部署 `dist/` |

每个 Release 附带 `SHA256SUMS.txt`。为什么不能直接双击 `index.html`、如何校验、如何从 0.7 升级：见 [docs/22_v1发布.md](./docs/22_v1发布.md)。变更记录：[CHANGELOG.md](./CHANGELOG.md)。

**CI**：`.github/workflows/pages.yml` 在默认分支通过类型检查、Vitest、Playwright 与产物白名单后发布 `dist/` 并用真实 URL 复验；`.github/workflows/release.yml` 在 `v*` 标签上构建、打包 `-web.zip`、生成 SHA256 并创建 GitHub Release。
**接手开发**：先读 [HANDOFF.md](./HANDOFF.md)（环境陷阱、画布拖拽管线的设计约束），再看 [docs/INTERACTION_EXECUTION.md](./docs/INTERACTION_EXECUTION.md) 的轮次台账（当前到第七轮「作者复核」）。

Catena 解决从私人杂乱思考到对外可读成果之间的**机械重复与上下文断裂**问题。你可以在自由画布中零摩擦捕获素材、渐进补充语义关系与原文溯源，再通过**活引用**将选定内容投影为 **Aurea** 成果章节，最终经白名单审批冻结为可离线独立打开的 HTML / 精选 JSON 快照。

## 核心特性（P0 闭环）
- **自由捕获（不强制分类）**：粘贴文本、链接、图片或附件即刻落盘，标题与来源可后补。
- **可追溯语义关系**：支持 `来源于 (derived_from)`、`支持`、`反驳 / 限制`、`回应`、`一般关联`；内置 DAG 防循环来源校验与源卡修订漂移提示。
- **Aurea 同源表达**：同一对象可被阅读块、图文块、依据关系图、双方案比较块活引用；修改源卡正文时草稿实时同步，不复制正文。
- **作者复核**：改一处来源后集中查看「影响哪些章节与表达块、哪些判断仍指向旧修订、哪些作者说明待确认」，并对照 V1/V2 的正文与公开范围变化。
- **白名单发布与隐私边界**：发布前逐项确认公开范围；私人卡片默认硬阻断，绝不进入公开 HTML/JSON 源码；历史发布快照永久冻结。
- **本地优先与零云端 AI 依赖**：全部数据保存在本地浏览器 IndexedDB，无须注册账号，无云端推理费用；支持完整私有 ZIP 备份与跨浏览器恢复。

### v1 新增
- **画布**：空格/中键平移、左键框选、多选等比缩放、图层拖拽排序/锁定/显隐、7 组右键菜单、章节拖拽排序。
- **捕获条**：常驻输入，文本/链接/文件选择/拖放。
- **读者预览**：边写边看读者视角，未批准材料直接标出并跳转审批。
- **交付**：画布导出 Markdown/PNG/SVG、Aurea 直接导出分页 PDF、冻结发布可取消；封面可署名与副标题，图片图注按章编号。
- **系统**：撤销提示（含数量）、专注模式 `⌘.`、就地编辑、axe 可访问性门禁与反 AI 味设计门禁。

## 技术栈
- **前端工程**：Vite + React 19 + TypeScript (strict)
- **空间画布**：`@xyflow/react`
- **状态与事务**：Zustand + Immer + 统一 `ActionRegistry` / `SelectionEngine` / `HistoryEngine`
- **本地存储与打包**：Dexie.js (IndexedDB + Blob) + `fflate` (ZIP) + DOMPurify
- **测试体系**：Vitest（核心引擎单测）+ Playwright（真实浏览器 E2E 与离线 `file://` 验收）

## 快速开始
```bash
# 1. 使用 .node-version 指定的 Node.js 24.12.0 安装锁定依赖
npm ci

# 2. 运行核心引擎单元测试
npm test

# 3. 启动本地开发服务器
npm run dev

# 4. 构建生产静态包（可直接部署至 Cloudflare Pages / Netlify / GitHub Pages）
npm run build

# 5. 安装测试浏览器并运行端到端自动化测试
npx playwright install chromium
npx playwright test
```

也可以设置环境变量 `CATENA_CHROMIUM_EXECUTABLE`，用本机 Chromium 或 Edge 执行 Playwright。

## 静态部署与离线应用

| 平台 | 构建与发布 |
| --- | --- |
| Cloudflare Pages | 构建命令 `npm run build`，构建输出目录 `dist`。见 [Cloudflare Pages 构建配置](https://developers.cloudflare.com/pages/configuration/build-configuration/) |
| Netlify | 构建命令 `npm run build`，发布目录 `dist`。见 [Vite on Netlify](https://docs.netlify.com/build/frameworks/framework-setup-guides/vite/) |
| GitHub Pages | 将 `dist/` 目录作为 Pages 静态产物上传。构建产物采用相对路径，同一份产物可用在根域名或仓库子路径。见 [GitHub Pages 发布配置](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site) |

GitHub 仓库的 **Settings → Pages → Build and deployment → Source** 选择 **GitHub Actions**。工作流在 PR 和推送时检查类型、单测、构建和真实浏览器 E2E。默认分支通过后只上传通过文件白名单校验的 `dist/`，并使用部署步骤返回的实际 URL 验证 Manifest、Service Worker、离线重开和本地保存。测试下载和私有 ZIP 留在本地测试目录。也可手动复验已部署站点。

```bash
npm run test:pages -- https://owner.github.io/repository/
```

本地也可以先在同构子路径下预演 Pages，用同一套验收脚本验证 Manifest、Service Worker、离线启动与本地保存：

```bash
npm run build
npx vite preview --base=/Catena/ --port 4173    # 与 /<repo>/ 部署等价
npm run test:pages -- http://127.0.0.1:4173/Catena/
```

用 `npm run preview` 预览生产构建。PWA 在 HTTPS 或 localhost 的生产构建中注册 Service Worker，首次在线加载并完成缓存后可离线重开。项目内容和附件保存在浏览器的 IndexedDB。换域名或浏览器时可用私有 ZIP 迁移。Aurea 导出的独立 HTML 可直接用 `file://` 打开。

## 目录结构
```text
catena-starter/
├── AGENTS.md                 # AI 辅助研发（Codex/Cursor）工程宪法
├── CODEX_TASKS.md            # 分步施工任务单与验收指令
├── docs/
│   ├── 01_机会与竞品.md       # 竞品与证据基线
│   ├── 03_产品定义.md         # 产品边界、对象模型与 P0 验收标准
│   ├── 04_交互与视觉规范.md   # 冻结版交互、视觉 Token 与动作表
│   ├── USER_TEST_KIT.md      # 真实作者对照任务卡与读者盲测记录表
│   ├── LAUNCH_VIDEO_SCRIPT.md# 宣发视频分镜脚本与社媒文案
│   └── reference/            # V0.5 / V0.6 单文件交互原型参考
├── fixtures/                 # 标准测试项目数据（含 PRIVATE-TEST 探针）
├── src/
│   ├── types/schema.ts       # 核心 TS 数据契约与运行时校验
│   ├── engines/              # 纯逻辑引擎（选区/事务/语义/引用/复核/编译/备份/动作等）
│   ├── db/dexie.ts           # IndexedDB + Blob 本地持久化层
│   ├── store/                # Zustand 统一状态管理
│   └── styles/tokens.css     # Catena / Aurea 纸感视觉系统
└── tests/
    ├── unit/                 # Vitest 核心不变量单元测试
    └── e2e/                  # Playwright 全链路自动化测试
```

## 隐私与备份说明
- **私有备份 ZIP** 包含项目全部卡片、修订、图片附件与私人对象，**请勿直接分享给第三方**。
- **公开交付 HTML / JSON** 严格按发布清单白名单生成，不含未勾选或私人内容；外部来源链接需联网访问，已批准摘录与图片支持离线阅读。

## License
MIT License — 详见 [LICENSE](./LICENSE)。

## 画布常用操作

- 选中多个对象按 Ctrl/⌘ G 编组。选中完整组及其他对象后再次编组保留子组。侧栏「选组」选择指定层级，展开后可点选单个图层。Ctrl/⌘ Shift G 逐层解组。
- Shift 1 适应画布，Shift 2 适应所选卡片和图形，Shift 0 恢复实际大小。缩放菜单可返回上一视图。
- 同一浏览器、同一站点跨标签复制时请保持原标签页打开并等待保存。其他程序要用纯文本时，可在卡片右键菜单选择「复制正文为文本」。私人卡片和 AI 草稿不可使用该入口。
- 项目文件中的「对比冻结版本」可查看公开内容变化。已冻结的发布文件不会被覆盖。

## Windows 桌面版

Windows x64 开发环境需要 Rust stable、MSVC C++ 构建工具、WebView2 与仓库固定的 Node 版本。安装依赖后使用 `npm run desktop:dev` 启动，或使用 `npm run desktop:build` 构建 NSIS 安装包。网页继续使用 `npm run build`。

两端保存位置独立。换设备或更换版本前，在「项目文件」下载完整私有 ZIP。桌面端也可另存为 .catena，含私人材料和历史版本。打开该文件会将项目导入为本地副本。更改后请再次另存，以便迁移最新内容。详情见 [双端清单](docs/39_双端画布执行清单.md)。

桌面升级请先导出私有备份，再从 [发布页](https://github.com/LongMiki/Catena/releases) 获取新版本并核对校验值。当前不提供自动更新。
