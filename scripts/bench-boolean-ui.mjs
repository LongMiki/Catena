/**
 * Boolean UI benchmark: inserts two large paths through the real store, selects
 * them, confirms the >800-anchor warning and clicks 并. Reports wall time until
 * the single boolean result is rendered.
 *
 *   node scripts/bench-boolean-ui.mjs "http://127.0.0.1:4173/?bench=1"
 */
import { chromium } from '@playwright/test';

const url = process.argv[2] ?? 'http://127.0.0.1:4173/?bench=1';
const browser = await chromium.launch({ executablePath: process.env.CATENA_CHROMIUM_EXECUTABLE || undefined });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(url);
await page.waitForSelector('[data-testid="canvas-surface"]');
page.on('dialog', (dialog) => dialog.accept());

for (const count of [500, 1000, 2000, 4000, 8000]) {
  await page.evaluate(async (size) => {
    const store = window.__CATENA_STORE__;
    const make = (id, x) => ({
      id, kind: 'path', name: id, x, y: 320, w: 220, h: 180, rotation: 0,
      fill: '#efe4c9', stroke: '#45463e', weight: 1, opacity: 1, radius: 0,
      dashed: false, text: '', fontSize: 12, bold: false, align: 'start', closed: true, svg: '',
      points: Array.from({ length: size }, (_, index) => ({
        x: 2 + (index % 40) * 2.4, y: 2 + Math.floor(index / 40) * 3.2, dx: 0, dy: 0
      }))
    });
    store.getState().editDrawings('boolean-bench', [make(`bool-a-${size}`, 480), make(`bool-b-${size}`, 520)], []);
    store.getState().selectDrawings([`bool-a-${size}`, `bool-b-${size}`], []);
  }, count);
  await page.waitForTimeout(150);
  const started = Date.now();
  await page.getByRole('button', { name: '并', exact: true }).click();
  await page.waitForFunction(() => document.querySelectorAll('.drawing-node').length === 1, undefined, { timeout: 30000 });
  console.log(`${count}+${count} anchors: boolean UI ${Date.now() - started}ms`);
  await page.evaluate(async (size) => {
    const store = window.__CATENA_STORE__;
    const ids = store.getState().project.drawings.map((drawing) => drawing.id);
    store.getState().editDrawings('boolean-cleanup', [], ids);
  }, count);
}
await browser.close();
