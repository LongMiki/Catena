import { expect, test } from '@playwright/test';

async function cardX(page: import('@playwright/test').Page) {
  const box = await page.locator('.canvas-card').first().boundingBox();
  return box?.x ?? 0;
}

test('middle-button drag pans the canvas', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#/resume');
  await page.waitForSelector('[data-testid="canvas-surface"]');
  const before = await cardX(page);
  await page.mouse.move(700, 740);
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(860, 740, { steps: 8 });
  await page.mouse.up({ button: 'middle' });
  expect(await cardX(page)).toBeGreaterThan(before + 80);
});

test('space + left drag pans, and plain left drag box-selects', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#/resume');
  await page.waitForSelector('[data-testid="canvas-surface"]');
  const before = await cardX(page);
  await page.keyboard.down('Space');
  await page.mouse.move(700, 740);
  await page.mouse.down();
  await page.mouse.move(840, 740, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.up('Space');
  expect(await cardX(page)).toBeGreaterThan(before + 60);

  await page.keyboard.press('Escape');
  await page.mouse.move(1000, 100);
  await page.mouse.down();
  await page.mouse.move(250, 700, { steps: 10 });
  await page.mouse.up();
  await expect(page.locator('.canvas-card.is-selected')).not.toHaveCount(0);
  await expect(page.locator('.canvas-context-toolbar')).toContainText('已选');
});

test('the card context menu groups layers, alignment and export', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#/resume');
  await page.waitForSelector('[data-testid="canvas-card-C01"]');
  await page.getByTestId('canvas-card-C01').click({ button: 'right' });
  const menu = page.getByRole('group', { name: '画布右键菜单' });
  for (const label of ['编辑', '组织', '层级', '对齐', '状态', '导出', '危险']) {
    await expect(menu.getByText(label, { exact: true })).toBeVisible();
  }
  await expect(menu.getByRole('button', { name: '置顶' })).toBeVisible();
  await expect(menu.getByRole('button', { name: '水平居中' })).toBeVisible();
  const download = page.waitForEvent('download');
  await menu.getByRole('button', { name: '导出选中为 Markdown' }).click();
  expect((await download).suggestedFilename()).toMatch(/\.md$/);
});

test('clicking the empty canvas clears the selection', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#/resume');
  await page.waitForSelector('[data-testid="canvas-card-C01"]');
  await page.getByTestId('canvas-card-C01').click();
  await expect(page.locator('.canvas-card.is-selected')).toHaveCount(1);
  await page.mouse.click(1100, 500);
  await expect(page.locator('.canvas-card.is-selected')).toHaveCount(0);
});

test('a blank project shows the three-step onboarding', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#/resume');
  await page.waitForSelector('[data-testid="canvas-surface"]');
  await page.getByTestId('project-files-open').click();
  await page.getByTestId('project-new').click();
  await page.waitForTimeout(400);
  await page.getByTestId('project-files-close').click();
  const guide = page.locator('.canvas-onboarding');
  await expect(guide).toBeVisible();
  await expect(guide.locator('li')).toHaveCount(3);
  await expect(page.getByRole('button', { name: '聚焦捕获条' })).toBeVisible();
});
