import { expect, test } from '@playwright/test';

test('empty states tell the author the next step in Aurea and publish', async ({ page }) => {
  await page.goto('/#/resume');
  await page.getByTestId('project-files-open').click();
  await page.getByTestId('project-new').click();
  await page.getByTestId('project-files-close').click();

  await page.getByRole('button', { name: 'Aurea 成果', exact: true }).click();
  await expect(page.locator('.catena-empty-title')).toHaveText(['这一节还没有内容']);
  await page.getByRole('button', { name: '从材料库选择' }).click();
  await expect(page.getByTestId('sidebar-library')).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('button', { name: '预览与发布', exact: true }).click();
  await expect(page.getByTestId('empty-publish')).toBeVisible();
  await expect(page.getByTestId('empty-publish')).toContainText('还没有可发布的正文');
  await page.getByTestId('empty-publish').getByRole('button', { name: '去 Aurea 加入材料' }).click();
  await expect(page.getByTestId('report-title')).toBeVisible();
});

test('layer search explains the miss and clears the filters', async ({ page }) => {
  await page.goto('/#/resume');
  const sidebar = page.getByRole('complementary', { name: '画布侧栏' });
  await sidebar.getByRole('textbox', { name: '搜索图层' }).fill('绝不存在的关键词');
  await expect(page.getByTestId('empty-layers')).toBeVisible();
  await expect(page.getByTestId('empty-layers')).toContainText('没有匹配的图层');
  await page.getByTestId('empty-layers').getByRole('button', { name: '清除筛选' }).click();
  await expect(page.getByTestId('empty-layers')).toHaveCount(0);
  await expect(page.getByTestId('layer-card-U07')).toBeVisible();
});
