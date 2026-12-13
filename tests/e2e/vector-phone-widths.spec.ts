import { expect, test } from '@playwright/test';

test.use({ hasTouch: true, isMobile: true, browserName: 'chromium' });

for (const width of [360, 430]) {
  test(`phone width ${width}px keeps the canvas and inspector usable`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/#/resume');
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="50"><rect width="80" height="50" fill="#efe4c9" stroke="#45463e"/></svg>';
    // @ts-expect-error Node's Buffer exists in the Playwright runner.
    await page.getByTestId('svg-vector-input').setInputFiles({ name: `phone-${width}.svg`, mimeType: 'image/svg+xml', buffer: Buffer.from(svg) });
    await expect(page.locator('.drawing-node')).toHaveCount(1);
    await expect(page.getByRole('complementary', { name: '图形属性' })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    const close = page.getByRole('button', { name: '关闭属性栏' });
    if (await close.isVisible()) await close.tap();
    await expect(page.getByTestId('canvas-surface')).toBeVisible();
  });
}
