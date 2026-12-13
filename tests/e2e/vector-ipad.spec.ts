import { devices, expect, test } from '@playwright/test';

test.use({ ...devices['iPad Pro 11'], browserName: 'webkit' });

test('Safari/iPad (WebKit simulated): 24px pen + pressure + gesture zoom', async ({ page }) => {
  await page.goto('/#/resume');
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="60"><rect x="0" y="0" width="100" height="60" fill="#efe4c9" stroke="#45463e"/></svg>';
  // @ts-expect-error Node's Buffer exists in the Playwright runner.
  await page.getByTestId('svg-vector-input').setInputFiles({ name: 'ipad.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg) });
  await page.locator('.drawing-node').dblclick();
  const hit = page.locator('.vector-anchor-hit').first();
  const box = (await hit.boundingBox())!;
  expect(box.width).toBeGreaterThanOrEqual(20);
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.evaluate(({ x, y }) => {
    const target = document.elementFromPoint(x, y)!;
    target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'pen', pressure: 0.8, clientX: x, clientY: y }));
    target.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'pen', pressure: 0, clientX: x, clientY: y }));
  }, { x, y });
  await expect(page.locator('.vector-anchor[data-selected="true"]')).toHaveCount(1);
  const zoom = page.locator('.canvas-toolbar button[aria-label="实际大小"]');
  const before = await zoom.innerText();
  await page.evaluate(() => {
    const surface = document.querySelector('.canvas-surface') as HTMLElement;
    surface.dispatchEvent(new Event('gesturestart', { bubbles: true, cancelable: true }));
    const change = new Event('gesturechange', { bubbles: true, cancelable: true });
    Object.defineProperty(change, 'scale', { value: 1.6 });
    surface.dispatchEvent(change);
    surface.dispatchEvent(new Event('gestureend', { bubbles: true, cancelable: true }));
  });
  await expect.poll(async () => zoom.innerText()).not.toBe(before);
});

test('iPad WebKit publish screenshot regression', async ({ page }) => {
  await page.goto('/#/resume');
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="90" height="55"><path d="M0 0 H90 V55 H0 Z" fill="#efe4c9" stroke="#45463e" stroke-width="2"/></svg>';
  // @ts-expect-error Node's Buffer exists in the Playwright runner.
  await page.getByTestId('svg-vector-input').setInputFiles({ name: 'ipad-figure.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg) });
  const layers = page.getByRole('complementary', { name: '画布侧栏' });
  await layers.getByRole('button', { name: '汇报中的重复整理', exact: true }).click();
  await layers.getByRole('button', { name: 'ipad-figure', exact: true }).click({ modifiers: ['Shift'] });
  await page.getByRole('complementary', { name: '混合选区' }).getByTestId('projection-add').click();
  await page.getByRole('button', { name: '预览与发布', exact: true }).click();
  await page.getByRole('checkbox', { name: /ipad-figure/ }).check();
  const required = page.getByRole('group', { name: '必选正文' }).getByRole('checkbox');
  for (const box of await required.all()) await box.check();
  await page.getByRole('button', { name: '确认并冻结发布' }).click();
  await expect(page.getByText('已冻结 V1')).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '下载 HTML', exact: true }).click()]);
  const stream = await download.createReadStream();
  const decoder = new TextDecoder();
  let html = '';
  for await (const chunk of stream!) html += decoder.decode(chunk, { stream: true });
  html += decoder.decode();
  expect(html).toContain('data:image/png;base64,');
  await page.setViewportSize({ width: 834, height: 900 });
  await page.screenshot({ path: 'test-results/publish-ipad.png', fullPage: true });
});
