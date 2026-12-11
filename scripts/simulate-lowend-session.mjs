/**
 * Simulated low-end device / user session (docs/15). NOT human research.
 *
 * Runs the demo project through one complete author journey on two synthetic
 * devices: a normal desktop and a cheap laptop (4x CPU, Fast 3G, 4 cores, 4 GB,
 * 1366x768). Records wall time per step, page errors and whether the journey
 * reaches a frozen release.
 *
 * Usage: node scripts/simulate-lowend-session.mjs [url]
 */
import { writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const url = process.argv[2] ?? 'http://127.0.0.1:4173/Catena/';
const PROFILES = [
  { id: 'desktop', label: '桌面 1×（1440×900）', width: 1440, height: 900, cpu: 1, net: null, cores: 8, memory: 8 },
  { id: 'low-end', label: '廉价笔记本（1366×768 / 4× / 3G）', width: 1366, height: 768, cpu: 4, net: { latency: 150, downloadThroughput: 1.6 * 1024 * 1024 / 8, uploadThroughput: 750 * 1024 / 8, connectionType: 'cellular3g' }, cores: 4, memory: 4 }
];

async function journey(profile) {
  const browser = await chromium.launch({ executablePath: process.env.CATENA_CHROMIUM_EXECUTABLE || undefined });
  const context = await browser.newContext({ viewport: { width: profile.width, height: profile.height } });
  await context.addInitScript(({ cores, memory }) => {
    try {
      Object.defineProperty(Navigator.prototype, 'hardwareConcurrency', { configurable: true, get: () => cores });
      Object.defineProperty(Navigator.prototype, 'deviceMemory', { configurable: true, get: () => memory });
    } catch { /* older engines */ }
  }, { cores: profile.cores, memory: profile.memory });
  const page = await context.newPage();
  const session = await context.newCDPSession(page);
  if (profile.cpu > 1) await session.send('Emulation.setCPUThrottlingRate', { rate: profile.cpu });
  if (profile.net) await session.send('Network.emulateNetworkConditions', { offline: false, ...profile.net });

  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const steps = [];
  const step = async (name, action) => {
    const started = Date.now();
    try {
      await action();
      steps.push({ name, ms: Date.now() - started, ok: true });
    } catch (error) {
      steps.push({ name, ms: Date.now() - started, ok: false, error: String(error).slice(0, 160) });
      throw error;
    }
  };

  let completed = false;
  try {
    await step('打开工作台', async () => {
      await page.goto(url, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('[data-testid="canvas-surface"]', { timeout: 120_000 });
    });
    await step('选中一张卡', async () => {
      await page.getByRole('button', { name: '适应画布' }).click();
      await page.waitForTimeout(300);
      await page.locator('[data-testid="canvas-card-C01"]').click();
      await page.waitForSelector('.canvas-context-toolbar', { timeout: 30_000 });
    });
    await step('转换表达并加入章节', async () => {
      await page.locator('.canvas-context-toolbar').getByRole('button', { name: '转换表达' }).click();
      await page.getByRole('button', { name: '加入章节' }).click();
      await page.waitForTimeout(200);
    });
    await step('切到 Aurea', async () => {
      await page.getByRole('button', { name: 'Aurea 成果', exact: true }).click();
      await page.waitForSelector('[data-testid="report-section"]', { timeout: 30_000 });
    });
    await step('打开发布审批', async () => {
      await page.getByRole('button', { name: '预览与发布', exact: true }).click();
      await page.waitForSelector('[data-testid="publish-summary"]', { timeout: 30_000 });
    });
    await step('批准全部必选正文', async () => {
      const boxes = page.locator('[data-testid^="publish-approve-"]');
      const count = await boxes.count();
      for (let index = 0; index < count; index += 1) {
        const box = boxes.nth(index);
        if (await box.isEnabled() && !(await box.isChecked())) await box.check();
      }
    });
    await step('冻结发布', async () => {
      await page.getByTestId('publish-freeze').click();
      await page.waitForSelector('[data-testid="publish-latest"]', { timeout: 120_000 });
    });
    completed = true;
  } catch { /* recorded in steps */ }

  const stamp = await page.evaluate(() => {
    const text = document.body.innerText.match(/v0\.7\.0[^\s]*/);
    return text ? text[0] : null;
  }).catch(() => null);
  await browser.close();
  return { profile, steps, errors, completed, stamp };
}

const results = [];
for (const profile of PROFILES) {
  process.stdout.write(`${profile.label} … `);
  results.push(await journey(profile));
  process.stdout.write('done\n');
}

const rows = results.flatMap((result) => result.steps.map((step, index) =>
  `| ${index === 0 ? result.profile.label : ''} | ${step.name} | ${step.ms}ms | ${step.ok ? '✓' : '✗ ' + (step.error ?? '')} |`));

const total = (result) => result.steps.reduce((sum, step) => sum + step.ms, 0);
const doc = `# Catena · 15 模拟设备与模拟用户

**日期** ${new Date().toISOString().slice(0, 10)} ｜ **站点** ${url} ｜ **性质** 技术模拟，不是真人研究

## 设备

| 配置 | 视口 | CPU | 网络 | cores / memory |
| --- | --- | --- | --- | --- |
${PROFILES.map((p) => `| ${p.label} | ${p.width}×${p.height} | ${p.cpu}× | ${p.net ? 'Fast 3G（150ms / 1.6Mbps）' : '本地'} | ${p.cores} / ${p.memory} GB |`).join('\n')}

## 同一作者旅程的墙钟时间

| 设备 | 步骤 | 用时 | 结果 |
| --- | --- | --- | --- |
${rows.join('\n')}

| 汇总 | 桌面 | 低端 |
| --- | --- | --- |
| 全流程 | ${total(results[0])}ms | ${total(results[1])}ms |
| 页面错误 | ${results[0].errors.length} | ${results[1].errors.length} |
| 走完并冻结 | ${results[0].completed ? '是' : '否'} | ${results[1].completed ? '是' : '否'} |
| 构建标记 | ${results[0].stamp ?? '未知'} | ${results[1].stamp ?? '未知'} |

## 怎么读这组数

- 它是**同一套脚本**在两个合成设备上的执行时间，能回答"这条链路在 4× CPU + 3G 下会不会卡死/超时"，不能回答"真人愿不愿意用"。
- 低端配置是 1366×768 + 4× CPU + Fast 3G + 4 核 / 4GB 的保守近似，不是某一台真实机器。
- 页面错误为 0 只说明没有未捕获异常，不说明交互体感可以接受。

## 复现

\`\`\`powershell
npx vite preview --base=/Catena/ --port 4173 --strictPort
node scripts/simulate-lowend-session.mjs http://127.0.0.1:4173/Catena/
\`\`\`
`;

await writeFile('docs/15_模拟设备与用户.md', doc);
console.log(rows.join('\n'));
console.log(`total desktop=${total(results[0])}ms low-end=${total(results[1])}ms completed=${results.map((r) => r.completed).join('/')} errors=${results.map((r) => r.errors.length).join('/')}`);
console.log('wrote docs/15_模拟设备与用户.md');
