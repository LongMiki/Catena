import { expect, test } from '@playwright/test';

test('command palette supports both chords, fuzzy names and IDs, arrow navigation, and disabled modes', async ({ page }) => {
  await page.goto('/#/resume');
  const canvas = page.getByLabel('空间画布', { exact: true });
  await canvas.focus();
  await page.keyboard.press('Control+/');
  const palette = page.getByRole('dialog', { name: '命令面板' });
  const search = palette.getByRole('combobox', { name: '搜索命令' });
  await expect(search).toBeFocused();
  await search.fill('view');
  const first = await search.getAttribute('aria-activedescendant');
  await search.press('ArrowDown');
  await expect(search).not.toHaveAttribute('aria-activedescendant', first ?? '');
  await expect(palette.getByRole('option', { selected: true })).toBeVisible();

  await search.fill('新笔');
  await expect(palette.getByRole('option', { name: /新建笔记.*note\.new/ })).toBeVisible();
  await search.fill('md.rprt');
  await expect(palette.getByRole('option', { name: /mode\.report/ })).toHaveAttribute('aria-selected', 'true');
  await search.press('Enter');
  await expect(page.getByLabel('Aurea 成果草稿')).toBeVisible();
  await page.keyboard.press('Control+k');
  await search.fill('note.new');
  const disabled = palette.getByRole('option', { name: /note\.new/ });
  await expect(disabled).toHaveAttribute('aria-disabled', 'true');
  await search.press('Enter');
  await expect(palette).toBeVisible();
  await expect(page.getByLabel('Aurea 成果草稿')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(palette).toHaveCount(0);
});

test('the registry shortcut table traps focus and text inputs do not fire canvas actions', async ({ page }) => {
  await page.goto('/#/resume');
  const canvas = page.getByLabel('空间画布', { exact: true });
  await canvas.focus();
  await page.keyboard.press('?');
  const shortcuts = page.getByRole('dialog', { name: '快捷键表' });
  const close = shortcuts.getByRole('button', { name: '关闭快捷键表' });
  await expect(close).toBeFocused();
  await expect(shortcuts.getByRole('heading', { name: '历史与视图' })).toBeVisible();
  await expect(shortcuts.getByText('新建笔记', { exact: true })).toBeVisible();
  await expect(shortcuts.getByText('Ctrl/⌘ / 或 Ctrl/⌘ K')).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(close).toBeFocused();
  const count = await page.locator('.canvas-card').count();
  await page.keyboard.press('n');
  await page.keyboard.press('2');
  await expect(shortcuts).toBeVisible();
  await expect(page.locator('.canvas-card')).toHaveCount(count);
  await page.keyboard.press('Escape');
  await expect(canvas).toBeFocused();

  const filter = page.getByRole('textbox', { name: '搜索图层' });
  await filter.press('n');
  await filter.press('2');
  await filter.press('?');
  await expect(filter).toHaveValue('n2?');
  await expect(shortcuts).toHaveCount(0);
  await expect(page.locator('.canvas-card')).toHaveCount(count);

  await canvas.focus();
  await page.keyboard.press('n');
  const editor = page.getByRole('textbox', { name: '卡片正文' });
  await editor.pressSequentially('ngp2?');
  await expect(editor).toHaveValue('ngp2?');
  await expect(page.locator('.canvas-card')).toHaveCount(count + 1);
  await editor.press('Control+k');
  const command = page.getByRole('dialog', { name: '命令面板' });
  await expect(command).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(editor).toBeFocused();
  await expect(editor).toHaveValue('ngp2?');
  await editor.press('Escape');
  await expect(editor).toHaveCount(0);
  await expect(canvas).toBeFocused();
  await expect(page.locator('.canvas-card.is-selected')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('.canvas-card.is-selected')).toHaveCount(0);
});

test('Esc closes dialogs, palette and the context menu without clearing the underlying selection', async ({ page }) => {
  await page.goto('/#/resume');
  const card = page.locator('.react-flow__node[data-id="U07"] .canvas-card');
  await card.locator('strong').click({ button: 'right' });
  const menu = page.getByRole('group', { name: '画布右键菜单' });
  await expect(menu).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(menu.getByRole('button', { name: '编辑卡片' })).toBeFocused();
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('dialog', { name: '命令面板' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('button', { name: '编辑卡片' })).toBeFocused();

  const files = page.getByRole('button', { name: '项目文件', exact: true });
  await files.click();
  const dialog = page.getByRole('dialog', { name: '项目文件' });
  await expect(dialog.getByRole('button', { name: '关闭项目文件' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(dialog.getByRole('button', { name: '恢复示例项目' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(files).toBeFocused();
  await expect(menu).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(card).toHaveClass(/is-selected/);
  await page.keyboard.press('Escape');
  await expect(card).not.toHaveClass(/is-selected/);
});

test('reader HTML stacks evidence and comparison at 740px without horizontal scrolling', async ({ page, context }, testInfo) => {
  await page.setViewportSize({ width: 740, height: 850 });
  await page.goto('/#/resume');
  await page.getByRole('button', { name: '预览与发布', exact: true }).click();
  const required = page.getByRole('group', { name: '必选正文' }).getByRole('checkbox');
  await expect(required.first()).toBeVisible();
  for (const input of await required.all()) await input.check();
  await page.getByRole('checkbox', { name: '批准 汇报中的重复整理', exact: true }).check();
  await page.getByRole('button', { name: '确认并冻结发布' }).click();
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '下载 HTML', exact: true }).click()]);
  const path = testInfo.outputPath('reader-740.html');
  await file.saveAs(path);
  const reader = await context.newPage();
  await reader.setViewportSize({ width: 740, height: 850 });
  await reader.goto((path.startsWith('/') ? 'file://' : 'file:///') + path.replaceAll('\\', '/'));
  for (const width of [740, 390, 360, 320]) {
    await reader.setViewportSize({ width, height: 850 });
    for (const selector of ['.evidence-map', '.compare']) {
      await expect.poll(() => reader.locator(selector).evaluate((element) =>
        getComputedStyle(element).gridTemplateColumns.split(' ').length)).toBe(1);
    }
    expect(await reader.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
  const evidence = reader.getByText('来源于 · 汇报中的重复整理', { exact: true });
  await evidence.focus();
  await reader.keyboard.press('Enter');
  await expect(evidence.locator('..')).toHaveAttribute('open', '');
  await reader.close();
});

test('registered canvas shortcuts derive, connect, switch tools and temporarily pan', async ({ page }) => {
  await page.goto('/#/resume');
  const canvas = page.getByLabel('空间画布', { exact: true });
  const source = page.locator('.react-flow__node[data-id="U07"]');
  await source.locator('strong').click();
  const cards = page.locator('.canvas-card');
  const count = await cards.count();
  await page.keyboard.press('d');
  await expect(cards).toHaveCount(count + 1);
  await expect(page.locator('.canvas-card.kind-insight.is-selected')).toHaveCount(1);
  await page.keyboard.press('Control+z');
  await expect(cards).toHaveCount(count);
  await canvas.focus();
  await page.keyboard.press('h');
  await expect(canvas).toHaveClass(/tool-hand/);
  await page.keyboard.press('v');
  await expect(canvas).toHaveClass(/tool-select/);
  await page.keyboard.down('Space');
  await expect(canvas).toHaveClass(/is-space-panning/);
  await page.keyboard.up('Space');
  await expect(canvas).not.toHaveClass(/is-space-panning/);
  const edges = page.locator('.react-flow__edge');
  const edgeCount = await edges.count();
  await page.keyboard.press('c');
  await expect(canvas).toHaveClass(/tool-connect/);
  await source.locator('strong').click();
  await page.locator('.react-flow__node[data-id="C01"] strong').click();
  await expect(edges).toHaveCount(edgeCount + 1);
  await expect(canvas).toHaveClass(/tool-select/);
});

