import { expect, test } from '@playwright/test';

test('a layer row can be locked and unlocked in place', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#/resume');
  await page.waitForSelector('[data-testid="canvas-card-C01"]');
  const lock = page.getByTestId('layer-lock-C01');
  await lock.click();
  await expect(lock).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('canvas-card-C01')).toHaveAttribute('data-locked', 'true');
  await lock.click();
  await expect(page.getByTestId('canvas-card-C01')).toHaveAttribute('data-locked', 'false');
});

test('dragging a layer row changes the stacking order', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#/resume');
  await page.waitForSelector('[data-testid="layer-card-C01"]');
  const order = () => page.getByRole('complementary', { name: '画布侧栏' })
    .locator('[data-testid^="layer-card-"]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-testid')));
  const before = await order();
  await page.evaluate(() => {
    const from = document.querySelector('[data-testid="layer-card-A01"]')?.closest('.catena-layer-row');
    const to = document.querySelector('[data-testid="layer-card-C01"]')?.closest('.catena-layer-row');
    if (!from || !to) throw new Error('layer rows missing');
    const data = new DataTransfer();
    from.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: data }));
    to.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: data }));
    to.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data }));
  });
  const after = await order();
  expect(after).not.toEqual(before);
  expect(after.indexOf('layer-card-A01')).toBeLessThan(after.indexOf('layer-card-C01'));
});

test('dragging a section in the outline reorders the report', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#/resume');
  await page.getByRole('button', { name: 'Aurea 成果', exact: true }).click();
  const sidebar = page.getByRole('complementary', { name: 'Aurea 侧栏' });
  const sections = sidebar.locator('.catena-outline-section');
  await expect(sections).toHaveCount(2);
  await sections.nth(1).dragTo(sections.nth(0));
  await expect(sections.first()).toContainText('02 / 两种路径');
});

test('print calls the browser print path from the Aurea toolbar', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    (window as unknown as { __printed: boolean }).__printed = false;
    window.print = () => { (window as unknown as { __printed: boolean }).__printed = true; };
  });
  await page.goto('/#/resume');
  await page.getByRole('button', { name: 'Aurea 成果', exact: true }).click();
  await page.getByTestId('report-print').click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __printed: boolean }).__printed)).toBe(true);
});

test('hiding a layer removes it from the canvas and restores it', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#/resume');
  await page.waitForSelector('[data-testid="canvas-card-C01"]');
  await page.getByTestId('layer-hide-C01').click();
  await expect(page.getByTestId('canvas-card-C01')).toHaveCount(0);
  await page.getByTestId('layer-hide-C01').click();
  await expect(page.getByTestId('canvas-card-C01')).toHaveCount(1);
});

test('dragging a corner handle scales the multi-selection proportionally', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#/resume');
  await page.waitForSelector('[data-testid="canvas-card-C01"]');
  await page.getByTestId('canvas-card-C01').click();
  await page.getByTestId('canvas-card-U05').click({ modifiers: ['Shift'] });
  await expect(page.locator('.canvas-scale-box')).toBeVisible();
  const before = await page.getByTestId('canvas-card-C01').boundingBox();
  const handle = await page.getByTestId('scale-handle-se').boundingBox();
  await page.mouse.move(handle!.x + 5, handle!.y + 5);
  await page.mouse.down();
  await page.mouse.move(handle!.x + 85, handle!.y + 45, { steps: 8 });
  await page.mouse.up();
  const after = await page.getByTestId('canvas-card-C01').boundingBox();
  expect(after!.width).toBeGreaterThan(before!.width + 20);
});

test('the canvas can be exported as PNG', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#/resume');
  await page.waitForSelector('[data-testid="canvas-surface"]');
  await page.mouse.click(1100, 500, { button: 'right' });
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: '导出画布为 PNG' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.png$/);
  const path = await file.path();
  expect(path).toBeTruthy();
});

test('the research chain bar shows every stage and jumps to Aurea', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#/resume');
  const chain = page.getByRole('navigation', { name: '研究链路' });
  await expect(chain).toBeVisible();
  for (const label of ['捕获', '关系', '表达', '复核', '发布']) {
    await expect(chain).toContainText(label);
  }
  await expect(chain).toContainText('未冻结');
  await chain.getByRole('button', { name: /表达/ }).click();
  await expect(page.getByLabel('Aurea 成果草稿')).toBeVisible();
});

test('canvas background presets change and persist', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#/resume');
  const surface = page.getByTestId('canvas-surface');
  await surface.waitFor();
  const before = await surface.evaluate((el) => getComputedStyle(el).backgroundColor);
  await page.getByTestId('canvas-bg-cool').click();
  const after = await surface.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(after).not.toBe(before);
  expect(after).toBe('rgb(244, 245, 246)');
  await expect(page.getByText('已保存', { exact: true })).toBeVisible();
  await page.reload();
  await surface.waitFor();
  await expect.poll(async () => surface.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(244, 245, 246)');
});

test('typed HEX and dark paper get a contrast-safe canvas tone', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#/resume');
  const surface = page.getByTestId('canvas-surface');
  await surface.waitFor();
  const hex = page.getByLabel('自定义背景 HEX');
  await hex.fill('#1F242B');
  await hex.press('Enter');
  await expect(surface).toHaveAttribute('data-tone', 'dark');
  await expect.poll(async () => surface.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(31, 36, 43)');
  const heading = page.locator('.canvas-card.kind-heading').first();
  await expect.poll(async () => heading.evaluate((el) => getComputedStyle(el).color)).toBe('rgb(247, 242, 231)');
  await page.getByTestId('canvas-card-C01').click();
  await expect(page.getByTestId('canvas-card-C01')).toHaveClass(/is-selected/);
  await expect(page.getByText('已保存', { exact: true })).toBeVisible();
  await page.reload();
  await surface.waitFor();
  await expect(surface).toHaveAttribute('data-tone', 'dark');
  await expect.poll(async () => surface.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(31, 36, 43)');
});
