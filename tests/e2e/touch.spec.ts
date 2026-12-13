import { expect, test } from '@playwright/test';

// Simulated phone: 390×844, touch enabled. The sidebar/inspector are hidden at
// this width, so selection and the peek sheet have to carry the interaction.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });

test('touch: tapping a card selects it and opens the projection sheet', async ({ page }) => {
  await page.goto('/#/resume');
  await expect(page.getByTestId('canvas-surface')).toBeVisible();
  await page.getByRole('button', { name: '适应画布' }).tap();
  await page.waitForTimeout(200);

  const box = await page.locator('.canvas-card').first().boundingBox();
  expect(box).not.toBeNull();
  await page.touchscreen.tap(box!.x + box!.width / 2, box!.y + 40);
  const bar = page.locator('.canvas-context-toolbar');
  await expect(bar).toContainText('已选 1 张');

  await bar.getByRole('button', { name: '转换表达' }).tap();
  const sheet = page.getByRole('complementary', { name: '同源表达预览' });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole('button', { name: '加入章节' })).toBeVisible();

  const sheetBox = await sheet.boundingBox();
  expect(sheetBox!.y + sheetBox!.height).toBeLessThanOrEqual(844);
  await sheet.getByRole('button', { name: '关闭属性栏' }).tap();
  await expect(sheet).toHaveCount(0);
});
