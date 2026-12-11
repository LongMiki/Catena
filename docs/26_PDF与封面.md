# Catena · 26 直接 PDF、封面署名与图注

**日期** 2026-12-11 ｜ **版本** 1.0.3 ｜ **依据** [25_发布物品牌化.md](./25_发布物品牌化.md)

这一轮补上发布物的三件"完成度"：不用打印对话框的 PDF、可署名的封面、像书一样的图注。

---

## 1. 直接导出 PDF

![PDF 阅读器里的封面](./screenshots/26-pdf.png)

- 入口：预览与发布 →「导出预览 PDF」；冻结后 →「下载 PDF」。
- A4（794×1123 px @96dpi），页边 68px；封面、目录、章节、页脚自动分页。
- 页码在页脚：封面写「封面」，其余 `第 N / M 页`；页脚左侧固定 `Catena · 纂`。
- 每页以 2× JPEG 嵌入 PDF，中文、字体、印章与离线 HTML 完全一致；不依赖打印对话框。
- 实现：`src/engines/pdf.ts`（纯 PDF 写入器，无第三方 PDF 库）+ `src/engines/exportPdf.ts`（分页与光栅化）。
- 示例：demo 项目 4 页，284 KB。

**诚实限制**：文字被光栅化，PDF 里不可选中/复制；这是为了在不嵌入中文字体（几 MB）的前提下保证离线一致。需要可选文本时仍可用「打印 → 另存为 PDF」。

## 2. 封面副标题与作者

- 文档属性新增「封面副标题」「作者署名」两个字段，也可在封面上直接编辑副标题。
- 三个出口都生效：Aurea 草稿、冻结 HTML、PDF；精选 JSON 的 `report` 同步。
- 作者显示在封面元信息行（`№ 001 · 作者 · RESEARCH EDITION`）。

![封面署名](./screenshots/26-cover.png)

## 3. 图片图注

- 图片表达块改为 `<figure class="plate">` + `<figcaption>`，不再用段落伪装图注。
- 每章用 CSS counter 自动编号：`图 01 · …`，编号在章内重置。
- 图注：赭石 2px 左边线、宋体 12px；图注前的编号用等宽字体。
- 图注与图片同块，打印时 `break-inside: avoid`，不会被切页。
- App 内的图注同样加左边线与 `图 NN` 标签；图注仍是可编辑的「读者说明」。

## 4. 代码位置

| 文件 | 改动 |
| --- | --- |
| `src/engines/pdf.ts` | 最小 PDF 写入器：Catalog / Pages / 每页 JPEG / xref |
| `src/engines/exportPdf.ts` | 解析发布 HTML、A4 分页、页脚、JPEG 光栅化、下载 |
| `src/components/workspace/workspaceActions.ts` | `files.releasePdf`、`files.previewPdf` |
| `src/components/publish/PublishPreview.tsx` | 两个 PDF 按钮 |
| `src/types/schema.ts` / `useCatenaStore.ts` | `Report.subtitle` / `author` |
| `src/components/report/ReportWorkspace.tsx` | 副标题就地编辑、作者元信息 |
| `src/engines/compiler.ts` | 封面副标题/作者、figure/figcaption、图注计数器 |
| `src/engines/projectFiles.ts` | 静态发布白名单接受 `figure` / `figcaption` |
| `tests/unit/pdf.test.ts` | PDF 结构单测 |
| `tests/e2e/pdf.spec.ts` | 真实下载、`%PDF-1.4`、页数 ≥ 2 |

## 5. 验证

| 检查 | 结果 |
| --- | --- |
| typecheck | 0 错误 |
| 单测 | 36/36 |
| E2E | 79/79 |
| PDF 实测 | 4 页 / 284 KB，阅读器可打开、页脚正确 |
| axe / 设计门禁 | 通过 |
| 静态发布 | 私密内容仍不进入 HTML/JSON |

## 6. 未做

- PDF 可选中文字（需要嵌入中文字体，体积换体验，暂不做）；
- 图注支持来源/版权行（当前图注就是读者说明）；
- 自定义封面背景图或版式模板；
- 目录页码（PDF 页码由浏览器/阅读器显示，未做书内目录页码）。
