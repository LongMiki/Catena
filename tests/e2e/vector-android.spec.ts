import { expect, test } from '@playwright/test';

test.use({ viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2.6, browserName: 'chromium' });

test('Android viewport (simulated): stylus tap and 24px target', async ({ page, context }) => {
  await page.goto('/');
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="60"><rect x="0" y="0" width="100" height="60" fill="#efe4c9" stroke="#45463e"/></svg>';
  // @ts-expect-error Node's Buffer exists in the Playwright runner.
  await page.getByTestId('svg-vector-input').setInputFiles({ name: 'phone.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg) });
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
    surface.dispatchEvent(new TouchEvent('touchstart', { touches: [touch(1, 320, 400), touch(2, 520, 400)], bubbles: true, cancelable: true }));
    surface.dispatchEvent(new TouchEvent('touchmove', { touches: [touch(1, 260, 400), touch(2, 580, 400)], bubbles: true, cancelable: true }));
    surface.dispatchEvent(new TouchEvent('touchend', { touches: [], bubbles: true, cancelable: true }));
  });
  await expect.poll(async () => zoom.innerText()).not.toBe(before);
});
