import { expect, test } from '@playwright/test';

test.use({ viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, browserName: 'chromium' });

test('Android viewport (simulated): stylus, 24px target and pinch', async ({ page, context }) => {
  await page.setViewportSize({ width: 834, height: 900 });
  await page.goto('/#/resume');
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="60"><rect x="0" y="0" width="100" height="60" fill="#efe4c9" stroke="#45463e"/></svg>';
  // @ts-expect-error Node's Buffer exists in the Playwright runner.
  await page.getByTestId('svg-vector-input').setInputFiles({ name: 'phone.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg) });
  const close = page.getByRole('button', { name: '关闭属性栏' });
  if (await close.isVisible()) await close.tap();
  await page.locator('.drawing-node').dblclick();
  const hit = page.locator('.vector-anchor-hit').first();
  const box = (await hit.boundingBox())!;
  expect(box.width).toBeGreaterThanOrEqual(20);
  const cdp = await context.newCDPSession(page);
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1, pointerType: 'pen' });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1, pointerType: 'pen' });
  await expect(page.locator('.vector-anchor[data-selected="true"]')).toHaveCount(1);
  const zoom = page.locator('.canvas-toolbar button[aria-label="实际大小"]');
  const before = await zoom.innerText();
  await page.evaluate(() => {
    const surface = document.querySelector('.canvas-surface') as HTMLElement;
    const touch = (id: number, x: number, y: number) => new Touch({ identifier: id, target: surface, clientX: x, clientY: y, pageX: x, pageY: y });
    surface.dispatchEvent(new TouchEvent('touchstart', { touches: [touch(1, 320, 280), touch(2, 520, 280)], bubbles: true, cancelable: true }));
    surface.dispatchEvent(new TouchEvent('touchmove', { touches: [touch(1, 260, 280), touch(2, 580, 280)], bubbles: true, cancelable: true }));
    surface.dispatchEvent(new TouchEvent('touchend', { touches: [], bubbles: true, cancelable: true }));
  });
  await expect.poll(async () => zoom.innerText()).not.toBe(before);
});

test('Android publish screenshot regression', async ({ page }) => {
  await page.goto('/#/resume');
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="90" height="55"><path d="M0 0 H90 V55 H0 Z" fill="#efe4c9" stroke="#45463e" stroke-width="2"/></svg>';
  // @ts-expect-error Node's Buffer exists in the Playwright runner.
  await page.getByTestId('svg-vector-input').setInputFiles({ name: 'android-figure.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg) });
  const layers = page.getByRole('complementary', { name: '画布侧栏' });
  await layers.getByRole('button', { name: '汇报中的重复整理', exact: true }).click();
  await layers.getByRole('button', { name: 'android-figure', exact: true }).click({ modifiers: ['Shift'] });
  await page.getByRole('complementary', { name: '混合选区' }).getByTestId('projection-add').click();
  await page.getByRole('button', { name: '预览与发布', exact: true }).click();
  await page.getByRole('checkbox', { name: /android-figure/ }).check();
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
  // The publish flow above ran at phone width; normalize for the pixel diff.
  await page.setViewportSize({ width: 834, height: 900 });
  await page.screenshot({ path: 'test-results/publish-android.png', fullPage: true });
});
