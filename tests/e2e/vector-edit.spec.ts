import { expect, test, type Page } from '@playwright/test';

async function rectTool(page: Page) {
  await page.getByText('图形与组件', { exact: true }).click();
  await page.locator('.drawing-menu').getByRole('button', { name: '矩形', exact: true }).click();
  await page.getByLabel('绘图区').click({ position: { x: 320, y: 300 } });
}

async function enterNodes(page: Page) {
  await page.locator('.drawing-node').dblclick();
  await expect(page.getByTestId('vector-toolbar')).toBeVisible();
}

test('double-clicking a rectangle enters node editing with four anchors', async ({ page }) => {
  await page.goto('/');
  await rectTool(page);
  await enterNodes(page);
  await expect(page.getByRole('complementary', { name: '图形属性' })).toBeVisible();
  await expect(page.locator('.vector-anchor')).toHaveCount(4);
  await expect(page.locator('.drawing-node')).toHaveAttribute('data-node-edit', 'true');
});

test('dragging an anchor moves the node and commits one undo', async ({ page }) => {
  await page.goto('/');
  await rectTool(page);
  await enterNodes(page);
  const path = page.locator('.drawing-node svg g[opacity] path').first();
  const before = await path.getAttribute('d');
  const anchor = page.locator('.vector-anchor').first();
  const box = await anchor.boundingBox();
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await page.mouse.down();
  await page.mouse.move(box!.x + 46, box!.y + 34, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => path.getAttribute('d')).not.toBe(before);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => path.getAttribute('d')).toBe(before);
});

test('double-clicking a segment inserts an anchor', async ({ page }) => {
  await page.goto('/');
  await rectTool(page);
  await enterNodes(page);
  const node = await page.locator('.drawing-node').boundingBox();
  await page.mouse.dblclick(node!.x + node!.width / 2, node!.y + 2);
  await expect(page.locator('.vector-anchor')).toHaveCount(5);
});

test('a selected anchor can be smoothed and turned back into a corner', async ({ page }) => {
  await page.goto('/');
  await rectTool(page);
  await enterNodes(page);
  await page.locator('.vector-anchor').first().click();
  await expect(page.getByTestId('vector-smooth')).toBeEnabled();
  await page.getByTestId('vector-smooth').click();
  await expect(page.locator('.vector-anchor').first()).toHaveAttribute('data-smooth', 'true');
  await page.getByTestId('vector-corner').click();
  await expect(page.locator('.vector-anchor').first()).toHaveAttribute('data-smooth', 'false');
});

test('deleting a selected anchor keeps the path valid', async ({ page }) => {
  await page.goto('/');
  await rectTool(page);
  await enterNodes(page);
  await page.locator('.vector-anchor').first().click();
  await page.getByTestId('vector-delete').click();
  await expect(page.locator('.vector-anchor')).toHaveCount(3);
});

test('the close toggle opens and closes the path', async ({ page }) => {
  await page.goto('/');
  await rectTool(page);
  await enterNodes(page);
  const path = page.locator('.drawing-node svg g[opacity] path').first();
  await expect.poll(async () => (await path.getAttribute('d'))?.endsWith('Z')).toBe(true);
  await page.getByTestId('vector-close').click();
  await expect.poll(async () => (await path.getAttribute('d'))?.endsWith('Z')).toBe(false);
  await page.getByTestId('vector-close').click();
  await expect.poll(async () => (await path.getAttribute('d'))?.endsWith('Z')).toBe(true);
});

test('the pen closes a path by clicking back on the first node', async ({ page }) => {
  await page.goto('/');
  await page.getByText('图形与组件', { exact: true }).click();
  await page.locator('.drawing-menu').getByRole('button', { name: '钢笔路径', exact: true }).click();
  const overlay = page.getByLabel('绘图区');
  await overlay.click({ position: { x: 280, y: 320 } });
  await overlay.click({ position: { x: 360, y: 360 } });
  await overlay.click({ position: { x: 420, y: 310 } });
  await overlay.click({ position: { x: 280, y: 320 } });
  await expect(page.locator('.drawing-node')).toHaveCount(1);
  const path = page.locator('.drawing-node svg g[opacity] path').first();
  await expect.poll(async () => (await path.getAttribute('d'))?.endsWith('Z')).toBe(true);
});
