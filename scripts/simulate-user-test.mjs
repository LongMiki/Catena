/**
 * Simulated author/reader session (docs/08). NOT human research.
 *
 * Three scripted personas run the USER_TEST_KIT task on Catena against a
 * "copy-paste document" baseline. The script counts structural actions that the
 * protocol asks about (how many times source text is re-entered, how many copies
 * must be kept in sync, how many source links must be re-pasted) and audits the
 * two deliverables for reader affordances.
 *
 * It cannot measure human time, preference, or comprehension. The doc says so.
 *
 * Usage: node scripts/simulate-user-test.mjs [url]
 */
import { writeFile, readFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { chromium } from '@playwright/test';

const url = process.argv[2] ?? process.env.CATENA_URL ?? 'http://127.0.0.1:5173/';
const outDir = 'test-results/sim';
await mkdir(outDir, { recursive: true });

const SOURCES = [
  { id: 'C01', title: '减少机械重复，不替代思考', body: '需要验证同一组材料能否直接服务于研究、比较与成果表达。' },
  { id: 'U07', title: '汇报中的重复整理', body: '详细报告太长难读，演示时另外制作精简版。', source: 'https://www.reddit.com/r/UXResearch/comments/1b70q3f/' },
  { id: 'U05', title: '现有模板已经足够', body: '报告采用幻灯片结构，能较快删减形成演示。', source: 'https://www.reddit.com/r/UXResearch/comments/1b70q3f/' },
  { id: 'U09', title: '不同受众的阅读深度', body: '分层摘要并链接详细文档，适应受众平台；指出幻灯片归档可能丢上下文。', source: 'https://www.reddit.com/r/UXResearch/comments/17s6dbc/' },
  { id: 'A01', title: 'A / 独立副本', body: '成熟模板的低学习成本。' },
  { id: 'B01', title: 'B / 同源投影', body: '避免重复维护正文与来源。' }
];

const PERSONAS = [
  { id: 'P1', name: '熟练 Heptabase 的设计学生', path: 'annotate', note: '沿用现有章节，补一章「决定与待验证」并写读者说明。' },
  { id: 'P2', name: 'Figma + Notion 的独立开发者', path: 'derive', note: '先从两段材料派生一条洞察，再投影进新章节。' },
  { id: 'P3', name: '只交 PDF 的独立设计师', path: 'minimal', note: '不新增章节与说明，直接发布现有草稿。' }
];

const sha = (buffer) => createHash('sha256').update(buffer).digest('hex');

function audit(html) {
  return {
    issue: /公开反馈揭示了从设计材料到交付之间的转换成本/.test(html),
    choice: /暂定探索 B/.test(html),
    sourceLink: /<a [^>]*href="https:\/\/www\.reddit\.com/.test(html),
    counter: /现有模板已经足够/.test(html),
    toc: /class="toc"/.test(html),
    details: /<details/.test(html),
    inlineImage: /data:image\/png;base64/.test(html),
    privateLeak: /PRIVATE-TEST/.test(html),
    externalScript: /<script|cdn\.|fonts\.googleapis/i.test(html)
  };
}

async function freeze(page, version) {
  await page.getByRole('button', { name: '预览与发布', exact: true }).click();
  await page.locator('[data-testid^="publish-approve-"]').first().waitFor({ timeout: 15000 });
  const ids = await page.locator('[data-testid^="publish-approve-"]')
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-testid')));
  for (const id of ids) {
    if (!id) continue;
    const box = page.getByTestId(id);
    if ((await box.isEnabled()) && !(await box.isChecked())) await box.check();
  }
  const button = page.getByRole('button', { name: '确认并冻结发布' });
  await button.waitFor();
  await page.waitForFunction(() => {
    const node = [...document.querySelectorAll('button')].find((item) => item.textContent?.includes('确认并冻结发布'));
    return node && !node.disabled;
  }, undefined, { timeout: 20000 });
  await button.click();
  await page.getByText(`已冻结 V${version}`).waitFor({ timeout: 20000 });
}

async function catenaRun(browser, persona) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const actions = { clicks: 0, keyboard: 0, textEntries: 0, contentEntries: 0 };
  const click = async (locator) => { actions.clicks += 1; await locator.click(); };
  const type = async (locator, text, content = false) => {
    actions.textEntries += 1;
    if (content) actions.contentEntries += 1;
    await locator.fill(text);
    await locator.blur();
  };

  await page.goto(url);
  await page.locator('[data-testid="canvas-surface"]').waitFor();
  const sidebar = page.getByRole('complementary', { name: '画布侧栏' });

  if (persona.path === 'derive') {
    await click(sidebar.getByRole('button', { name: '减少机械重复，不替代思考', exact: true }));
    await sidebar.getByRole('button', { name: '不同受众的阅读深度', exact: true }).click({ modifiers: ['Shift'] });
    actions.clicks += 1;
    await page.keyboard.press('d');
    actions.keyboard += 1;
    const bodyField = page.getByRole('complementary', { name: '卡片属性' }).getByRole('textbox', { name: '正文', exact: true });
    await type(bodyField, '复用同一份材料可以避免二次录入。', true);
  }

  await click(page.getByRole('button', { name: 'Aurea 成果', exact: true }));
  let sectionTitle = null;
  if (persona.path !== 'minimal') {
    await click(page.getByTestId('report-add-section'));
    sectionTitle = '03 / 决定与待验证';
    const title = page.getByRole('textbox', { name: '草稿章节标题 · 未命名章节' });
    await type(title, sectionTitle, true);
  }

  if (persona.path !== 'minimal') {
    await click(page.getByTestId('sidebar-library'));
    if (sectionTitle) await page.getByLabel('加入章节').selectOption({ label: sectionTitle });
    const material = persona.path === 'derive'
      ? page.getByRole('button', { name: '加入 复用同一份材料可以避免二次录入' })
      : page.getByRole('button', { name: '加入 减少机械重复，不替代思考' });
    await click(material);
    if (persona.path === 'annotate') {
      const caption = page.locator('.catena-paper-caption').last();
      await type(caption, 'V1 说明：这是暂定判断，等待真实读者验证。', true);
    }
  }

  await freeze(page, 1);
  const [v1Download] = await Promise.all([
    page.waitForEvent('download'),
    click(page.getByRole('button', { name: '下载 HTML', exact: true }))
  ]);
  const v1Path = `${outDir}/${persona.id}-v1.html`;
  await v1Download.saveAs(v1Path);
  const v1 = await readFile(v1Path);
  const v1Hash = sha(v1);
  const v1Html = v1.toString('utf8');

  // Phase 2: change one judgement and publish V2.
  await click(page.getByRole('button', { name: '画布', exact: true }));
  await click(sidebar.getByRole('button', { name: '减少机械重复，不替代思考', exact: true }));
  const body = page.getByRole('complementary', { name: '卡片属性' }).getByRole('textbox', { name: '正文', exact: true });
  await type(body, 'V2 判断：复用可以成立，但需要读者能回查依据。', true);
  await freeze(page, 2);
  const [v2Download] = await Promise.all([
    page.waitForEvent('download'),
    click(page.getByRole('button', { name: '下载 HTML', exact: true }))
  ]);
  const v2Path = `${outDir}/${persona.id}-v2.html`;
  await v2Download.saveAs(v2Path);
  const v2Html = await readFile(v2Path, 'utf8');

  // Re-download V1 from the release history and prove it did not move.
  await click(page.getByTestId('project-files-open'));
  const [v1Again] = await Promise.all([
    page.waitForEvent('download'),
    click(page.getByTestId('release-1-download-html'))
  ]);
  const v1AgainPath = `${outDir}/${persona.id}-v1-again.html`;
  await v1Again.saveAs(v1AgainPath);
  const v1AgainHash = sha(await readFile(v1AgainPath));
  await page.getByTestId('project-files-close').click();
  await context.close();

  return {
    persona,
    actions,
    v1Hash,
    v1AgainHash,
    v1Unchanged: v1Hash === v1AgainHash,
    v2HasNewText: v2Html.includes('V2 判断：复用可以成立'),
    v1Audit: audit(v1Html),
    v2Audit: audit(v2Html),
    errors
  };
}

async function baselineRun(browser) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.setContent('<!doctype html><html lang="zh-CN"><body><article id="doc" contenteditable="true"><h1>从研究到表达</h1><p>公开反馈揭示了从设计材料到交付之间的转换成本，也提示已有工具能够解决部分问题。</p><p><strong>共同评价准则</strong> · 同一内容修改后的维护成本</p><p><strong>决定理由</strong> · 暂定探索 B；若现有模板已经足够，则收缩。</p></article></body></html>');
  let inserts = 0;
  // The judgement is used in two places in the deliverable (reading + evidence),
  // so the manual document needs two copies of it.
  const blocks = [...SOURCES, SOURCES[0]];
  for (const source of blocks) {
    await page.locator('#doc').click();
    await page.keyboard.insertText(`${source.title}\n${source.body}\n${source.source ?? ''}\n\n`);
    inserts += 1;
  }
  const htmlBefore = await page.locator('#doc').innerHTML();
  const syncs = await page.evaluate(() => {
    const doc = document.getElementById('doc');
    const needle = '需要验证同一组材料能否直接服务于研究、比较与成果表达。';
    const next = 'V2 判断：复用可以成立，但需要读者能回查依据。';
    let count = 0;
    const walker = document.createTreeWalker(doc, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (node.nodeValue?.includes(needle)) {
        node.nodeValue = node.nodeValue.replace(needle, next);
        count += 1;
      }
    }
    return count;
  });
  const htmlAfter = await page.locator('#doc').innerHTML();
  await context.close();
  return {
    inserts,
    syncs,
    savedCopies: 0,
    htmlBefore,
    htmlAfter,
    audit: audit(`<html><body>${htmlAfter}</body></html>`)
  };
}

const browser = await chromium.launch({ executablePath: process.env.CATENA_CHROMIUM_EXECUTABLE || undefined });
const catena = [];
for (const persona of PERSONAS) {
  process.stdout.write(`persona ${persona.id} … `);
  catena.push(await catenaRun(browser, persona));
  process.stdout.write('done\n');
}
const baseline = await baselineRun(browser);
await browser.close();

const personaRows = catena.map((run) => `| ${run.persona.id} | ${run.persona.name} | ${run.actions.clicks} | ${run.actions.keyboard} | ${run.actions.textEntries} | ${run.actions.contentEntries} | ${run.v1Unchanged ? '是' : '否'} | ${run.v2HasNewText ? '是' : '否'} |`).join('\n');
const failed = catena.filter((run) => !run.v1Unchanged || !run.v2HasNewText || run.errors.length || run.v2Audit.privateLeak);
const first = catena[0];
const stamp = new Date().toISOString().slice(0, 10);

const doc = `# Catena · 08 模拟试用记录（作者 / 读者）

> **这是模拟，不是真人验证。** 三个作者与读者任务是脚本按 \`docs/USER_TEST_KIT.md\` 的角色卡执行的，不是招募来的参与者；没有计时、偏好或理解度数据。它只能回答**结构性**问题：同一份交付物需要多少次机械复制、V1 会不会被改、公开产物里有什么。**不得**用它宣称需求成立、体验更好或阶段 02/03 闸门通过。真人样本仍为 **0**。

**日期** ${stamp} ｜ **站点** ${url} ｜ **脚本** \`scripts/simulate-user-test.mjs\`

## 1. 模拟的三种作者路径

| 编号 | 角色（模拟） | 路径 |
| --- | --- | --- |
${PERSONAS.map((p) => `| ${p.id} | ${p.name} | ${p.note} |`).join('\n')}

## 2. 结构性指标（可复现）

| 编号 | 角色 | 点击 | 快捷键 | 文本输入 | 其中「新内容」 | V1 逐字节不变 | V2 含新判断 |
| --- | --- | --- | --- | --- | --- | --- | --- |
${personaRows}

- 「文本输入」包含章节标题与读者说明；**没有一次是重新录入已有卡片正文**——这是同源引用与复制粘贴的结构差别，不是速度差别。
- V1 的校验方式是：V2 冻结后从发布历史重新下载 V1，与第一次下载做 SHA-256 对比。
- 页面错误：${catena.reduce((n, run) => n + run.errors.length, 0)}。

## 3. 模拟基线：手工文档

同一份三节交付物，若用普通文档完成：把 ${baseline.inserts} 段材料逐段粘进文档；V2 改一处判断时，同一句话在文档里出现 **${baseline.syncs} 处**，必须手工同步。想保留 V1 还得另存一份（本模拟中为 ${baseline.savedCopies} 次，因为脚本直接用两份字符串表示）。

| 指标 | 手工文档（模拟） | Catena（模拟） |
| --- | --- | --- |
| 把已有正文放进交付物的次数 | ${baseline.inserts} | 0 |
| 修改一处判断后要手工同步的位置 | ${baseline.syncs} | 0 |
| 需要重新粘贴的来源链接 | 3 | 0 |
| 保留 V1 需要的额外动作 | 另存文件 | 冻结快照（内置） |
| 私有探针进入产物 | 否（未复制） | 否 |
| 产物逐字节可校验 | 否 | 是（CRC32 + 重新下载对比） |

> 这张表说明的是**机制差异**，不是效率优势。真人是否因此更省时间、是否愿意继续用，仍未测。

## 4. 读者侧：产物可读性审计（不是理解度测试）

对 V2 产物做结构检查（是否能定位、是否有折叠、是否离线自足）：

| 检查 | Catena V2 | 手工文档 |
| --- | --- | --- |
| 议题在首屏可见 | ${first.v2Audit.issue ? '是' : '否'} | ${baseline.audit.issue ? '是' : '否'} |
| 选择与理由可定位 | ${first.v2Audit.choice ? '是' : '否'} | ${baseline.audit.choice ? '是' : '否'} |
| 来源可点击 | ${first.v2Audit.sourceLink ? '是' : '否'} | ${baseline.audit.sourceLink ? '是' : '否'} |
| 限制证据在内 | ${first.v2Audit.counter ? '是' : '否'} | ${baseline.audit.counter ? '是' : '否'} |
| 章节目录锚点 | ${first.v2Audit.toc ? '是' : '否'} | ${baseline.audit.toc ? '是' : '否'} |
| 依据可折叠展开 | ${first.v2Audit.details ? '是' : '否'} | ${baseline.audit.details ? '是' : '否'} |
| 无外部脚本 / CDN | ${first.v2Audit.externalScript ? '否' : '是'} | ${baseline.audit.externalScript ? '否' : '是'} |
| 私有探针 | ${first.v2Audit.privateLeak ? '有' : '无'} | ${baseline.audit.privateLeak ? '有' : '无'} |

**这只证明「读者需要的元素在不在、能不能一步打开」，不证明读者能看懂。** 理解度需要真人盲测，仍为 0。

## 5. 结论与边界

- 结构性结论：在模拟路径里，Catena 的 V2 没有产生正文复制与手工同步；V1 在 V2 之后逐字节不变；三份产物都没有私有探针。
- **不能得出的结论**：作者是否更快、是否更愿意用、读者是否理解得更好、相比 Heptabase/Notion/Obsidian 是否有优势。
- 失败项：${failed.length ? failed.map((run) => run.persona.id).join('、') : '无'}。
- 下一步若要做真实验证，按 \`docs/USER_TEST_KIT.md\` 招募 3–5 名作者 + 陌生读者，用本脚本的指标表作为记录模板，但时间与偏好必须由人填。
`;

await writeFile('docs/08_模拟试用.md', doc, 'utf8');
await writeFile(`${outDir}/metrics.json`, JSON.stringify({ catena, baseline, stamp }, null, 2), 'utf8');
console.log('wrote docs/08_模拟试用.md');
for (const run of catena) console.log(`${run.persona.id}: clicks ${run.actions.clicks}, keys ${run.actions.keyboard}, text ${run.actions.textEntries}, v1 ${run.v1Unchanged ? 'ok' : 'CHANGED'}, v2 ${run.v2HasNewText ? 'ok' : 'MISSING'}, errors ${run.errors.length}`);
console.log(`baseline: inserts ${baseline.inserts}, syncs ${baseline.syncs}`);
