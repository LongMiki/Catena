/**
 * UI-layer benchmark for large research figures.
 * Requires the dev server (npm run dev) at the URL argument.
 *
 *   node scripts/bench-vector-ui.mjs http://127.0.0.1:5173/
 *
 * It inserts a 500/1000-anchor path through the real store, enters node
 * editing in the real canvas, drags one anchor and reports the p95 frame
 * interval. This is a UI measurement, not the kernel microbenchmark.
 */
import { chromium } from '@playwright/test';

const url = process.argv[2] ?? 'http://127.0.0.1:5173/';
const browser = await chromium.launch({ executablePath: process.env.CATENA_CHROMIUM_EXECUTABLE || undefined });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(url);
await page.waitForSelector('[data-testid="canvas-surface"]');

for (const count of [500, 1000]) {
  const id = `bench-${count}`;
  await page.evaluate(async ({ count, id }) => {
    const useCatenaStore = window.__CATENA_STORE__;
    const store = useCatenaStore.getState();
    const points = Array.from({ length: count }, (_, index) => ({
      x: 2 + (index % 40) * 2.4, y: 2 + Math.floor(index / 40) * 3.2, dx: 0, dy: 0
    }));
    store.editDrawings('benchmark', [{
      id, kind: 'path', name: `bench-${count}`, x: 480, y: 320, w: 220, h: 180,
      rotation: 0, fill: '#efe4c9', stroke: '#45463e', weight: 1, opacity: 1, radius: 0,
      dashed: false, text: '', fontSize: 12, bold: false, align: 'start',
      points, closed: true, svg: ''
    }], []);
    window.__CATENA_STORE__.getState().selectDrawings([id], []);
  }, { count, id });
  await page.locator('.drawing-node').dblclick();
  await page.waitForTimeout(300);
  const anchor = await page.locator('.vector-anchor').first().boundingBox();
  if (!anchor) throw new Error(`no anchor for ${count}`);
  await page.evaluate(() => {
    window.__frames = [];
    let last = performance.now();
    const tick = (time) => {
      window.__frames.push(time - last);
      last = time;
      if (window.__frames.length < 80) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await page.mouse.move(anchor.x + anchor.width / 2, anchor.y + anchor.height / 2);
  await page.mouse.down();
  await page.mouse.move(anchor.x + 60, anchor.y + 48, { steps: 20 });
  await page.mouse.up();
  const frames = await page.evaluate(() => window.__frames);
  const sorted = frames.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  const p95 = sorted[Math.max(0, Math.ceil(sorted.length * 0.95) - 1)] ?? 0;
  console.log(`${count} anchors: frames=${sorted.length} p50=${(sorted[Math.floor(sorted.length * 0.5)] ?? 0).toFixed(1)}ms p95=${p95.toFixed(1)}ms`);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(100);
  console.log(`${count} anchors: anchors in DOM after Escape=${await page.locator('.vector-anchor').count()}`);
  const gradientMs = await page.evaluate(async (drawingId) => {
    const store = window.__CATENA_STORE__;
    const drawing = store.getState().project.drawings.find((item) => item.id === drawingId);
    const started = performance.now();
    store.getState().editDrawings('gradient-bench', [{ ...drawing, fillType: 'linear', gradientFrom: '#ff0000', gradientTo: '#0000ff', gradientAngle: 45 }], []);
    const commit = performance.now() - started;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return { commit, total: performance.now() - started };
  }, id);
  console.log(`${count} anchors: gradient commit ${gradientMs.commit.toFixed(1)}ms, commit+paint ${gradientMs.total.toFixed(1)}ms`);
  const solidMs = await page.evaluate(async (drawingId) => {
    const store = window.__CATENA_STORE__;
    const drawing = store.getState().project.drawings.find((item) => item.id === drawingId);
    const started = performance.now();
    store.getState().editDrawings('solid-bench', [{ ...drawing, fill: '#336699' }], []);
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return performance.now() - started;
  }, id);
  console.log(`${count} anchors: solid paint ${solidMs.toFixed(1)}ms (baseline)`);
  const fillFrames = await page.evaluate(async (drawingId) => {
    const store = window.__CATENA_STORE__;
    const drawing = store.getState().project.drawings.find((item) => item.id === drawingId);
    const frames = [];
    let last = performance.now();
    let running = true;
    const tick = (time) => {
      frames.push(time - last);
      last = time;
      if (running) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    for (let index = 0; index < 20; index += 1) {
      store.getState().editDrawings('fill-bench', [{
        ...drawing,
        fill: index % 2 ? '#336699' : '#efe4c9',
        fillType: index % 2 ? 'linear' : 'solid'
      }], []);
      await new Promise((resolve) => setTimeout(resolve, 45));
    }
    running = false;
    const sorted = frames.slice(2).sort((a, b) => a - b);
    return sorted[Math.max(0, Math.ceil(sorted.length * 0.95) - 1)] ?? 0;
  }, id);
  console.log(`${count} anchors: fill frame p95 ${fillFrames.toFixed(1)}ms`);
  await page.evaluate(async (drawingId) => {
    window.__CATENA_STORE__.getState().editDrawings('cleanup', [], [drawingId]);
  }, id);
}
await browser.close();
