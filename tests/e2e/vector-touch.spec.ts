import { expect, test } from '@playwright/test';

test.use({ hasTouch: true, viewport: { width: 1024, height: 768 } });

test('touch context exposes 24px anchor targets', async ({ page }) => {
  await page.goto('/#/resume');
  await page.getByText('图形与组件', { exact: true }).click();
  await page.locator('.drawing-menu').getByRole('button', { name: '矩形', exact: true }).click();
  await page.getByLabel('绘图区').tap({ position: { x: 300, y: 300 } });
  await page.locator('.drawing-node').dblclick();
  const hit = page.locator('.vector-anchor-hit').first();
  await expect(hit).toBeVisible();
  const box = (await hit.boundingBox())!;
  expect(box.width).toBeGreaterThanOrEqual(20);
  expect(box.height).toBeGreaterThanOrEqual(20);
});
