import { expect, test } from '@playwright/test';

test('the composer captures a note from the canvas', async ({ page }) => {
  await page.goto('/#/resume');
  await page.waitForSelector('[data-testid="canvas-surface"]');
  const cards = page.locator('.react-flow__node');
  const before = await cards.count();
  await page.getByTestId('composer-input').fill('组合捕获：一条来自捕获条的材料');
  await page.getByTestId('composer-send').click();
  await expect(cards).toHaveCount(before + 1);
  await expect(page.getByRole('complementary', { name: '画布侧栏' })).toContainText('组合捕获');
});

test('the reader preview toggles next to the paper', async ({ page }) => {
  await page.goto('/#/resume');
  await page.getByRole('button', { name: 'Aurea 成果', exact: true }).click();
  const toggle = page.getByTestId('reader-preview-toggle');
  await toggle.click();
  const preview = page.getByTestId('reader-preview');
  await expect(preview).toBeVisible();
  await expect(preview).toContainText('读者预览');
  await expect(preview.getByRole('heading', { level: 1 })).toContainText('从研究到表达');
  await toggle.click();
  await expect(preview).toHaveCount(0);
});

test('focus mode hides the side panels and restores them', async ({ page }) => {
  await page.goto('/#/resume');
  await page.waitForSelector('[data-testid="canvas-surface"]');
  const sidebar = page.getByRole('complementary', { name: '画布侧栏' });
  await expect(sidebar).toBeVisible();
  await page.keyboard.press('Control+.');
  await expect(sidebar).toBeHidden();
  await page.keyboard.press('Control+.');
  await expect(sidebar).toBeVisible();
});

test('archiving shows an undo toast that restores the card', async ({ page }) => {
  await page.goto('/#/resume');
  await page.waitForSelector('[data-testid="canvas-card-C01"]');
  await page.getByTestId('canvas-card-C01').click();
  await page.keyboard.press('Control+k');
  const search = page.getByRole('combobox', { name: '搜索命令' });
  await search.fill('归档');
  await page.getByRole('option', { name: /归档卡片/ }).click();
  await page.getByRole('button', { name: '确认归档' }).click();
  const toast = page.getByTestId('undo-toast');
  await expect(toast).toBeVisible();
  await expect(page.getByTestId('canvas-card-C01')).toHaveCount(0);
  await page.getByTestId('undo-toast-undo').click();
  await expect(page.getByTestId('canvas-card-C01')).toHaveCount(1);
  await expect(toast).toHaveCount(0);
});

test('the inline edit action focuses the caption and saves text', async ({ page }) => {
  await page.goto('/#/resume');
  await page.getByRole('button', { name: 'Aurea 成果', exact: true }).click();
  const block = page.locator('[data-testid^="report-block-"]').first();
  await block.hover();
  await block.locator('[data-testid^="block-edit-"]').click();
  const caption = block.locator('.catena-paper-caption');
  await expect(caption).toBeFocused();
  await caption.fill('就地编辑的读者说明');
  await page.keyboard.press('Tab');
  await expect(block).toContainText('就地编辑的读者说明');
});

test('the reader preview flags unapproved material and jumps to approval', async ({ page }) => {
  await page.goto('/#/resume');
  await page.getByRole('button', { name: 'Aurea 成果', exact: true }).click();
  await page.getByTestId('reader-preview-toggle').click();
  const preview = page.getByTestId('reader-preview');
  const badge = preview.getByTestId('reader-approval');
  await expect(badge).toBeVisible();
  await expect(badge).toContainText('处未批准');
  await badge.click();
  await expect(page.getByTestId('publish-summary')).toBeVisible();
});

test('the composer accepts text dropped onto it', async ({ page }) => {
  await page.goto('/#/resume');
  await page.waitForSelector('[data-testid="canvas-surface"]');
  const input = page.getByTestId('composer-input');
  await input.evaluate((element, text) => {
    const composer = element.closest('.canvas-composer')!;
    const data = new DataTransfer();
    data.setData('text/plain', text);
    composer.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: data }));
    composer.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data }));
  }, '拖入的课程材料');
  await expect(input).toHaveValue(/拖入的课程材料/);
});
