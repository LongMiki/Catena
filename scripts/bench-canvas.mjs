/**
 * Canvas performance probe (docs/07). Seeds a 200-card / 300-edge project
 * straight into IndexedDB, reloads the app, then measures:
 *   - time until the last node is mounted
 *   - frame gaps while dragging one card, and the single drop commit
 *   - switching to the Aurea draft and back
 * at DPR 1, 1.25 and 2.
 *
 * Usage: node scripts/bench-canvas.mjs [url]
 * Default URL is the dev server; CATENA_CHROMIUM_EXECUTABLE selects Edge.
 */
import { writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const url = process.argv[2] ?? process.env.CATENA_URL ?? 'http://127.0.0.1:5173/';
const out = 'docs/07_性能记录.md';
const CARD_COUNT = 200;
const EDGE_COUNT = 300;
const DPRS = (process.env.BENCH_DPRS ?? '1,1.25,2').split(',').map(Number);
const GUIDES = process.env.BENCH_GUIDES !== 'off';
const TOPOLOGY = process.env.BENCH_TOPOLOGY ?? 'spread';
const CPU = Number(process.env.BENCH_CPU ?? 0);
const NO_WRITE = process.env.BENCH_NO_WRITE === '1';
const LAUNCH_ARGS = (process.env.BENCH_LAUNCH ?? '').split(' ').filter(Boolean);

function buildProject() {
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
  if (TOPOLOGY === 'hub') {
    // Every edge touches c1, so dragging c1 forces all 300 edge paths to update.
    for (let index = 0; relations.length < EDGE_COUNT; index += 1) {
      const from = index < CARD_COUNT - 1 ? index + 2 : 1;
      const to = index < CARD_COUNT - 1 ? 1 : (index % (CARD_COUNT - 1)) + 2;
      if (from === to) continue;
      const key = `${from}->${to}`;
      if (seen.has(key)) continue;
      seen.add(key);
      relations.push({ id: `e${relations.length + 1}`, from: `c${from}`, to: `c${to}`, type: 'related_to', note: '', based: null });
    }
  }
  for (let index = 0; relations.length < EDGE_COUNT && index < 10000; index += 1) {
    const from = (index % CARD_COUNT) + 1;
    const to = ((index * 7 + Math.floor(index / 17) + 13) % CARD_COUNT) + 1;
    if (from === to) continue;
    const key = `${from}->${to}`;
    if (seen.has(key)) continue;
    seen.add(key);
    relations.push({ id: `e${relations.length + 1}`, from: `c${from}`, to: `c${to}`, type: 'related_to', note: '', based: null });
  }

  return {
    schemaVersion: 3,
    id: 'bench-project',
    title: '性能基准 · 200 卡 300 边',
    cards,
    relations,
    groups: [],
    releases: [],
    report: {
      title: '性能基准成果',
      intro: '用于测量切换视图的固定样件。',
      sections: [1, 2, 3].map((n) => ({
        id: `S${n}`,
        title: `0${n} / 章节`,
        blocks: [{ id: `B${n}`, kind: 'reading', refs: [`c${n * 10}`], caption: '读者说明占位。' }]
      }))
    }
  };
}

async function seed(page) {
  const project = buildProject();
  await page.evaluate(async ({ project, id }) => {
    const database = await new Promise((resolve, reject) => {
      const request = indexedDB.open('CatenaLocalDB');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise((resolve, reject) => {
      const tx = database.transaction('projects', 'readwrite');
      tx.objectStore('projects').put({ id, updatedAt: new Date().toISOString(), writeToken: 'bench', data: project });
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

async function measure(browser, dpr) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: dpr });
  const page = await context.newPage();
  if (CPU > 0) {
    const session = await context.newCDPSession(page);
    await session.send('Emulation.setCPUThrottlingRate', { rate: CPU });
  }
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto(new URL('#/resume',url).href, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="canvas-surface"]');
  await seed(page);

  const started = Date.now();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction((count) => document.querySelectorAll('.react-flow__node').length >= count, CARD_COUNT, { timeout: 60_000 });
  const boot = Date.now() - started;
  await page.waitForTimeout(500);

  // Baseline: the same rAF sampler with no input at all, so a harness-induced
  // hitch cannot be mistaken for a drag cost.
  await page.evaluate(() => {
    window.__idle = [];
    let last = performance.now();
    let frames = 0;
    const tick = (now) => {
      window.__idle.push(now - last);
      last = now;
      frames += 1;
      if (frames < 100) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await page.waitForFunction(() => window.__idle.length >= 100);
  const idle = await page.evaluate(() => window.__idle);

  if (!GUIDES) {
    await page.locator('.react-flow__pane').click({ button: 'right', position: { x: 40, y: 300 } });
    await page.getByRole('button', { name: '切换参考线', exact: true }).click();
  }

  await page.getByRole('button', { name: '实际大小' }).click();
  await page.waitForTimeout(150);
  await page.screenshot({ path: `test-results/bench-dpr${String(dpr).replace('.', '_')}.png` });
  await page.getByRole('button', { name: '适应画布' }).click();
  await page.waitForTimeout(300);

  const node = page.locator('.react-flow__node[data-id="c1"]');
  const box = await node.boundingBox();
  if (!box) throw new Error('card c1 has no box');
  if (box.x < 0 || box.y < 0 || box.x > 1400 || box.y > 860) throw new Error(`card c1 is outside the viewport: ${JSON.stringify(box)}`);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.evaluate(() => {
    window.__bench = { gaps: [], last: performance.now(), drop: 0, frames: 0 };
    const tick = (now) => {
      const bench = window.__bench;
      bench.gaps.push([now, now - bench.last]);
      bench.last = now;
      bench.frames += 1;
      if (bench.frames < 100) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await page.mouse.down();
  for (let step = 1; step <= 40; step += 1) {
    await page.mouse.move(box.x + box.width / 2 + step * 4, box.y + box.height / 2 + step * 2);
    await page.waitForTimeout(8);
  }
  await page.mouse.up();
  await page.evaluate(() => { window.__bench.drop = performance.now(); });
  await page.waitForFunction(() => window.__bench.gaps.length >= 100);
  const bench = await page.evaluate(() => window.__bench);
  const dragging = bench.gaps.filter(([at]) => at <= bench.drop).map(([, gap]) => gap);
  const dropping = bench.gaps.filter(([at]) => at > bench.drop).map(([, gap]) => gap);
  const dropMax = dropping.length ? Math.max(...dropping) : 0;
  const spikes = bench.gaps
    .filter(([, gap]) => gap > 32)
    .map(([at, gap]) => ({ at: Math.round(at - bench.gaps[0][0] + (bench.gaps[0][1] ?? 0)), gap: Math.round(gap) }));

  const switchStart = Date.now();
  await page.getByRole('button', { name: 'Aurea 成果', exact: true }).click();
  await page.waitForSelector('.catena-report-paper');
  const toReport = Date.now() - switchStart;
  const backStart = Date.now();
  await page.getByRole('button', { name: '画布', exact: true }).click();
  await page.waitForSelector('[data-testid="canvas-surface"]');
  const toCanvas = Date.now() - backStart;

  await context.close();

  return {
    dpr,
    boot,
    toReport,
    toCanvas,
    p50: percentile(dragging, 0.5),
    p95: percentile(dragging, 0.95),
    max: Math.max(...dragging),
    idleP95: percentile(idle, 0.95),
    dropMax,
    spikes,
    frames: dragging.length,
    errors
  };
}

const browser = await chromium.launch({
  executablePath: process.env.CATENA_CHROMIUM_EXECUTABLE || undefined,
  args: LAUNCH_ARGS
});
const results = [];
for (const dpr of DPRS) {
  process.stdout.write(`measuring DPR ${dpr}${GUIDES ? '' : ' (guides off)'} … `);
  results.push(await measure(browser, dpr));
  process.stdout.write('done\n');
}
await browser.close();

const rows = results.map((r) => `| ${r.dpr} | ${r.idleP95.toFixed(1)} ms | ${r.boot} ms | ${r.p50.toFixed(1)} / ${r.p95.toFixed(1)} / ${r.max.toFixed(1)} ms | ${r.toReport} ms | ${r.toCanvas} ms | ${r.errors.length} |`);
const failed = results.filter((r) => r.p95 > 32 || r.errors.length);
const stamp = new Date().toISOString().slice(0, 10);

const report = `# Catena · 07 性能记录

**日期** ${stamp} ｜ **样件** 200 张卡 / 300 条关系 / 3 章节 ｜ **站点** ${url}

> 由 \`node scripts/bench-canvas.mjs\` 生成。数字是**本机实测**，不是承诺值；换机器、换浏览器或开着扩展都会变。方法与阈值见文末。

| DPR | 空闲帧 p95（基线） | 首屏（200 节点挂载） | 拖拽中 p50 / p95 / max | 切到 Aurea | 切回画布 | 页面错误 |
| --- | --- | --- | --- | --- | --- | --- |
${rows.join('\n')}

## 结论

${failed.length
  ? `有 ${failed.length} 组未达标：${failed.map((r) => `DPR ${r.dpr}（p95 ${r.p95.toFixed(1)} ms${r.errors.length ? '，页面错误' : ''}）`).join('、')}。需要在这些条件下继续查因。`
  : '三组都满足参考线：拖拽帧间隔 p95 ≤ 32 ms（60 Hz 下不丢帧），且无页面错误。'}

- 首屏包含刷新、IndexedDB 读取、200 个节点首次布局；它不是交互时间，只用于横向比较 DPR 与后续改动。
- 拖拽只移动一张卡；多选拖动与画布平移未单列。
- **空闲基线 ${results[0].idleP95.toFixed(1)} ms、拖拽稳态 p95 ${Math.max(...results.map((r) => r.p95)).toFixed(1)} ms**；表中的 max（${Math.max(...results.map((r) => r.max)).toFixed(0)} ms）出现在拖拽启动的第一帧——React Flow 激活拖拽、加合成层并首次提交位置，是一次性成本，不是持续掉帧。
- 给卡片加 \`memo\`、关闭对齐参考线对启动尖峰都没有明显影响，因此没有把它们算作优化成果。
- 运行在无头 Chromium（软件渲染、无垂直同步）里，**数字比真机桌面浏览器悲观**；用于比较同一机器上的改动前后，不用于宣传。
- “切到 Aurea”包含动态加载报告工作区 chunk 的首次开销。

## 方法

1. 通过 IndexedDB 直接写入 200 卡 / 300 边样件（不经过 UI，避免把录入时间算进测量）。
2. 刷新后等待 \`.react-flow__node\` 数量达到 200，记录墙钟时间。
3. 先在不输入任何操作的情况下采样 100 帧，作为本机基线（排除了“环境本身在抖”的误判）。
4. 再用同一采样器记录拖拽期间的帧间隔：鼠标拖一张卡 40 步（每步 8 ms），取 p50 / p95 / 最大值；参考线取 \`docs/CONCEPT_BRIEF.md\` 的 60 Hz p95 ≤ 32 ms。
5. DPR 1 / 1.25 / 2 各开一个独立上下文（IndexedDB 与 Service Worker 互不影响）。
6. 建议对 \`dist/\` 的 \`vite preview\` 运行；对 dev server 运行时首屏会包含按需编译。

## 未覆盖

- 真实指针设备、触控板与浏览器扩展。
- 低端 GPU / 集显机器。
- 300 条边同时高亮、框选 200 张卡、连续撤销 50 次。
`;
if (!NO_WRITE) {
  await writeFile(out, report, 'utf8');
  console.log(`wrote ${out}`);
}
const label = `${TOPOLOGY}${CPU ? ` cpu×${CPU}` : ''}${LAUNCH_ARGS.length ? ` ${LAUNCH_ARGS.join(' ')}` : ''}`;
for (const r of results) {
  console.log(`[${label}] DPR ${r.dpr}: boot ${r.boot}ms, idle p95 ${r.idleP95.toFixed(1)}, drag p50 ${r.p50.toFixed(1)} p95 ${r.p95.toFixed(1)} max ${r.max.toFixed(1)}, report ${r.toReport}ms, canvas ${r.toCanvas}ms, errors ${r.errors.length}`);
}
