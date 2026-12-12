import { test } from '@playwright/test';
test('vector node edit shot', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.getByText('图形与组件', { exact: true }).click();
  await page.locator('.drawing-menu').getByRole('button', { name: '矩形', exact: true }).click();
  await page.getByLabel('绘图区').click({ position: { x: 320, y: 300 } });
  await page.locator('.drawing-node').dblclick();
  await page.waitForTimeout(500);
  console.log('toolbar', await page.getByTestId('vector-toolbar').count());
  console.log('anchors', await page.locator('.vector-anchor').count());
  await page.screenshot({ path: 'test-results/30-vector.png' });
});
