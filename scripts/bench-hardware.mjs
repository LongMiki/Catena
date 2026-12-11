/**
 * Low-end hardware and 300-edge stress probe (docs/09).
 *
 * Simulates a weak machine with CDP CPU throttling (headless Chromium already
 * uses software rendering, so "GPU off" adds nothing measurable), and stresses
 * edge routing two ways: a hub card whose 300 edges all re-route while it moves,
 * and a full 200-card selection drag.
 *
 * Usage: node scripts/bench-hardware.mjs [url]
 */
import { writeFile, mkdir } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const url = process.argv[2] ?? process.env.CATENA_URL ?? 'http://127.0.0.1:4173/';
const CARD_COUNT = 200;
const EDGE_COUNT = 300;
const PROFILE_ARG = process.argv.find((arg) => arg === '--profile' || arg.startsWith('--profile='));
const PROFILE = Boolean(PROFILE_ARG);
const PROFILE_HUB = PROFILE_ARG === '--profile=hub' || process.argv.includes('--hub');

function buildProject(topology) {
  const at = '2026-12-01T00:00:00.000Z';
  const cards = Array.from({ length: CARD_COUNT }, (_, index) => ({
    id: `c${index + 1}`,
    kind: index % 7 === 0 ? 'insight' : 'fragment',
    title: `材料 ${index + 1}`,
    x: (index % 20) * 280,
    y: Math.floor(index / 20) * 190,
    w: 240,
    h: 160,
    group: null,
    private: false,
    archived: false,
    rev: [{
      id: `r${index + 1}`,
      body: `第 ${index + 1} 条材料的正文，用于性能测量的占位内容。`,
      source: '',
      asset: null,
      at,
      previousRevisionId: null
    }],
    current: `r${index + 1}`,
    at
  }));

  const relations = [];
  const seen = new Set();
  const push = (from, to) => {
    if (from === to) return;
    const key = `${from}->${to}`;
    if (seen.has(key)) return;
    seen.add(key);
    relations.push({ id: `e${relations.length + 1}`, from: `c${from}`, to: `c${to}`, type: 'related_to', note: '', based: null });
  };
  if (topology === 'hub') {
    for (let index = 0; relations.length < EDGE_COUNT; index += 1) {
      if (index < CARD_COUNT - 1) push(index + 2, 1);
      else push(1, ((index * 3) % (CARD_COUNT - 1)) + 2);
    }
  } else {
    for (let index = 0; relations.length < EDGE_COUNT; index += 1) {
      push((index % CARD_COUNT) + 1, ((index * 7 + Math.floor(index / 17) + 13) % CARD_COUNT) + 1);
    }
  }

  return {
    schemaVersion: 3,
    id: 'hardware-project',
    title: `压测 · ${topology}`,
    cards,
    relations,
    groups: [],
    releases: [],
    report: {
      title: '压测成果',
      intro: '',
      sections: [1, 2, 3].map((n) => ({
        id: `S${n}`,
        title: `0${n} / 章节`,
        blocks: [{ id: `B${n}`, kind: 'reading', refs: [`c${n * 10}`], caption: '' }]
      }))
    }
  };
}

async function seed(page, topology) {
  const project = buildProject(topology);
  await page.evaluate(async ({ project, id }) => {
    const database = await new Promise((resolve, reject) => {
      const request = indexedDB.open('CatenaLocalDB');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise((resolve, reject) => {
      const tx = database.transaction('projects', 'readwrite');
      tx.objectStore('projects').put({ id, updatedAt: new Date().toISOString(), writeToken: 'hardware', data: project });
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    database.close();
    localStorage.setItem('catena.active-project', id);
    sessionStorage.setItem('catena.active-project', id);
  }, { project, id: project.id });
}

function percentile(values, p) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
}

async function measure(browser, { label, topology, cpu, selectAll = false }) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  let session;
  if (cpu > 1) {
    session = await context.newCDPSession(page);
    await session.send('Emulation.setCPUThrottlingRate', { rate: cpu });
  }
  if (PROFILE) {
    session = session ?? await context.newCDPSession(page);
    await session.send('Profiler.enable');
    await session.send('Profiler.setSamplingInterval', { interval: 200 });
  }
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="canvas-surface"]');
  await seed(page, topology);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction((count) => document.querySelectorAll('.react-flow__node').length >= count, CARD_COUNT, { timeout: 90_000 });
  await page.waitForTimeout(600);
  await page.getByRole('button', { name: '适应画布' }).click();
  await page.waitForTimeout(300);

  if (selectAll) {
    await page.locator('[data-testid="canvas-surface"]').focus();
    await page.keyboard.press('Control+a');
    await page.waitForTimeout(200);
  }

  const node = page.locator('.react-flow__node[data-id="c1"]');
  const box = await node.boundingBox();
  if (!box) throw new Error(`${label}: c1 has no box`);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.evaluate(() => {
    window.__bench = { gaps: [], last: performance.now(), frames: 0 };
    const tick = (now) => {
      window.__bench.gaps.push(now - window.__bench.last);
      window.__bench.last = now;
      window.__bench.frames += 1;
      if (window.__bench.frames < 100) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await page.evaluate(() => {
    window.__catenaProfile = true;
    performance.clearMeasures();
  });
  await page.mouse.down();
  if (PROFILE) await session.send('Profiler.start');
  for (let step = 1; step <= 40; step += 1) {
    await page.mouse.move(box.x + box.width / 2 + step * 3, box.y + box.height / 2 + step * 2);
    await page.waitForTimeout(8);
  }
  await page.mouse.up();
  const profile = PROFILE ? (await session.send('Profiler.stop')).profile : null;
  const commits = await page.evaluate(() => {
    const entries = performance.getEntriesByName('catena-commit');
    return { count: entries.length, total: entries.reduce((sum, entry) => sum + entry.duration, 0) };
  });
  await page.waitForFunction(() => window.__bench.gaps.length >= 100);
  const samples = await page.evaluate(() => window.__bench.gaps);
  await context.close();

  return {
    label,
    topology,
    cpu,
    selectAll,
    p50: percentile(samples, 0.5),
    p95: percentile(samples, 0.95),
    max: Math.max(...samples),
    over32: samples.filter((gap) => gap > 32).length,
    errors,
    commits,
    profile
  };
}

const browser = await chromium.launch({ executablePath: process.env.CATENA_CHROMIUM_EXECUTABLE || undefined });
const configs = PROFILE
  ? [{ label: PROFILE_HUB ? '300 边汇卡 + 4× CPU（profile）' : '全选 200 卡 + 4× CPU（profile）', topology: PROFILE_HUB ? 'hub' : 'spread', cpu: 4, selectAll: !PROFILE_HUB }]
  : [
  { label: '基准（1× CPU，分散边）', topology: 'spread', cpu: 1 },
  { label: '低端机（4× CPU 降速）', topology: 'spread', cpu: 4 },
  { label: '300 边汇于一张卡', topology: 'hub', cpu: 1 },
  { label: '300 边汇卡 + 4× CPU', topology: 'hub', cpu: 4 },
  { label: '全选 200 卡拖动', topology: 'spread', cpu: 1, selectAll: true },
  { label: '全选 200 卡 + 4× CPU', topology: 'spread', cpu: 4, selectAll: true }
];
const results = [];
for (const config of configs) {
  process.stdout.write(`${config.label} … `);
  results.push(await measure(browser, config));
  process.stdout.write('done\n');
  const last = results[results.length - 1];
  process.stdout.write(`  commits: ${last.commits.count} (${last.commits.total.toFixed(1)}ms total)\n`);
}
await browser.close();

if (PROFILE) {
  await mkdir('test-results', { recursive: true });
  await writeFile('test-results/profile-drag.cpuprofile', JSON.stringify(results[0].profile));
  console.log(`wrote test-results/profile-drag.cpuprofile (${results[0].p95.toFixed(1)}ms p95 while profiling)`);
  process.exit(0);
}

const rows = results.map((r) => `| ${r.label} | ${r.p50.toFixed(1)} / ${r.p95.toFixed(1)} / ${r.max.toFixed(1)} ms | ${r.over32} | ${r.errors.length} |`).join('\n');
const failing = results.filter((r) => r.p95 > 32);
const stamp = new Date().toISOString().slice(0, 10);

const doc = `# Catena · 09 低端硬件与 300 边压力

**日期** ${stamp} ｜ **样件** 200 卡 / 300 边 ｜ **站点** ${url} ｜ **脚本** \`scripts/bench-hardware.mjs\`

> 这是**模拟**低端硬件，不是真机：用 Chrome DevTools Protocol 把 CPU 降速 4 倍，模拟"更慢的机器"。无头 Chromium 本来就是软件渲染，所以再关 GPU 不会产生新的信息。数字只用于同一台机器上的相对比较。

| 配置 | 拖拽帧间隔 p50 / p95 / max | >32 ms 帧数 | 页面错误 |
| --- | --- | --- | --- |
${rows}

## 结论

- 基准：p50 ${results[0].p50.toFixed(1)} ms，p95 ${results[0].p95.toFixed(1)} ms，参考线 32 ms。
- 4× CPU 降速下 p95 升到 **${results[1].p95.toFixed(1)} ms**（约 ${(1000 / results[1].p95).toFixed(0)} fps），拖拽明显不跟手。低端机上的 200 卡画布**不可用**，不是"略卡"。
- 300 条边汇于一张卡时，拖动这张卡会让所有边的端点重算：p95 ${results[2].p95.toFixed(1)} ms，${results[2].p95 > 32 ? '略高于' : '低于'}参考线；叠加 4× CPU 后 p95 ${results[3].p95.toFixed(1)} ms。
- 全选 200 卡一起拖动：p95 ${results[4].p95.toFixed(1)} ms（4× CPU 下 ${results[5].p95.toFixed(1)} ms）。
- **产品没有"300 条边同时高亮"这个状态**：边只能单条选中、悬停单条高亮。上表用"枢纽卡拖动（300 条边同时重算）"和"全选拖动"作为最接近的真实路径；没有为了压测新增一个假的全局高亮模式。

## 建议（未实施）

1. 节点按视口裁剪：200 卡里只有几十张在视口内，其余不应参与每帧 reconciliation。
2. 边的路径计算按需更新：拖动一张卡时只重算与之相连的边（现在 React Flow 会重算可见边）。
3. 低端机检测：若首帧 p95 连续超过阈值，自动降低阴影/高亮细节，而不是让用户自己发现卡。

## 未覆盖

- 真实集显笔记本、触控板与高 DPI 屏幕。
- 触控设备与手指拖拽。
- 300 条边同时改变关系类型（需要批量操作，产品未提供）。
`;

await writeFile('docs/09_低端硬件与压力.md', doc, 'utf8');
console.log('wrote docs/09_低端硬件与压力.md');
for (const r of results) console.log(`${r.label}: p50 ${r.p50.toFixed(1)} p95 ${r.p95.toFixed(1)} max ${r.max.toFixed(1)} over32 ${r.over32} errors ${r.errors.length}`);
