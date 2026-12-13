import { expect, test, type Locator, type Page } from '@playwright/test';

test('card width, position lock, keyboard nudge and viewport survive normal workspace actions', async ({page}) => {
  await page.goto('/#/resume');
  await page.getByTestId('layer-card-U07').click();
  const inspector = page.getByTestId('workspace-inspector');
  await inspector.getByText('布局与分组').click();
  const width = inspector.getByLabel('卡宽（画布单位）');
  await width.fill('320');
  await width.press('Tab');
  const node = page.locator('.react-flow__node[data-id="U07"]');
  await expect.poll(() => node.evaluate(el => el.getBoundingClientRect().width / Number(getComputedStyle(el.closest('.react-flow__viewport')!).transform.split('(')[1].split(',')[0]))).toBeCloseTo(320,0);
  const position = () => node.evaluate(el => (el as HTMLElement).style.transform);
  const baseline = await position();
  await page.getByTestId('canvas-surface').focus();
  await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(position).not.toBe(baseline);
  await page.keyboard.press('Control+z');
  await expect.poll(position).toBe(baseline);
  await inspector.getByRole('button',{name:'锁定位置'}).click();
  await page.getByTestId('canvas-surface').focus();
  await page.keyboard.press('ArrowDown');
  expect(await position()).toBe(baseline);
  await page.getByRole('button',{name:'实际大小'}).click();
  await page.reload();
  await expect(page.getByRole('button',{name:'实际大小'})).toHaveText('100%');
  await page.getByTestId('layer-card-U07').click();
  await inspector.getByText('布局与分组').click();
  await expect(inspector.getByRole('button',{name:'解锁位置'})).toBeVisible();
});

async function drag(page: Page, from: Locator, to: Locator) {
  const origin = await from.boundingBox();
  const target = await to.boundingBox();
  if (!origin || !target) throw new Error('连线端点不可见');
  await page.mouse.move(origin.x + origin.width / 2, origin.y + origin.height / 2);
  await page.mouse.down();
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 20 });
  await page.mouse.up();
}

test('double-click captures a note and Alt+E anchors an excerpt to the saved revision', async ({ page }) => {
  await page.goto('/#/resume');
  const pane = page.locator('.react-flow__pane');
  await pane.dblclick({ position: { x: 110, y: 210 } });
  const body = page.getByRole('textbox', { name: '卡片正文' });
  await body.fill('完整正文：保留这段原文。');
  await body.selectText();
  await body.press('Alt+e');
  const excerpt = page.locator('.canvas-card.kind-source').filter({ hasText: '摘录 ·' });
  await expect(excerpt).toContainText('完整正文：保留这段原文。');
  await excerpt.getByRole('button', { name: '出处回查' }).click();
  await expect(page.getByRole('complementary', { name: '出处回查' })).toContainText('完整正文：保留这段原文。');
  await page.getByRole('button', { name: '撤销', exact: true }).click();
  await expect(excerpt).toHaveCount(0);
});

test('dragging a reverse provenance edge rejects a cycle and edges open the inspector', async ({ page }) => {
  await page.goto('/#/resume');
  await page.getByLabel('新建连线类型').selectOption('derived_from');
  const from = page.locator('.react-flow__node[data-id="U07"] .react-flow__handle.source');
  const to = page.locator('.react-flow__node[data-id="C01"] .react-flow__handle.target');
  const edges = page.locator('.react-flow__edge');
  const count = await edges.count();
  await drag(page, from, to);
  await expect(page.getByRole('status')).toContainText('不能形成循环来源');
  await expect(edges).toHaveCount(count);
  await page.locator('.react-flow__edge[data-id="rel-1"]').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('complementary', { name: '关系属性' })).toBeVisible();
  await page.getByRole('button', { name: '关闭属性栏' }).click();
  await page.getByLabel('新建连线类型').selectOption('supports');
  await drag(page, from, to);
  await expect(edges).toHaveCount(count + 1);
  await expect(page.getByRole('combobox', { name: '关系类型', exact: true })).toHaveValue('supports');
});

test('Shift box selection groups cards, and a group drag is one undoable move', async ({ page }) => {
  await page.goto('/#/resume');
  const first = page.locator('.react-flow__node[data-id="U07"]');
  const second = page.locator('.react-flow__node[data-id="Q01"]');
  await expect(first).toBeVisible();
  const a = await first.boundingBox();
  const b = await second.boundingBox();
  if (!a || !b) throw new Error('示例卡片不可见');
  await page.keyboard.down('Shift');
  await page.mouse.move(Math.min(a.x, b.x) - 7, Math.min(a.y, b.y) - 7);
  await page.mouse.down();
  await page.mouse.move(Math.max(a.x + a.width, b.x + b.width) + 2,
    Math.max(a.y + a.height, b.y + b.height) + 2, { steps: 15 });
  await page.mouse.up();
  await page.keyboard.up('Shift');
  await expect(first.locator('.canvas-card')).toHaveClass(/is-selected/);
  await expect(second.locator('.canvas-card')).toHaveClass(/is-selected/);
  await page.getByRole('button', { name: '分组', exact: true }).click();
  const handle = page.locator('.canvas-group-label').getByText('未命名分组', { exact: true });
  const group = await handle.boundingBox();
  if (!group) throw new Error('分组标题不可见');
  await page.mouse.move(group.x + 20, group.y + 9);
  await page.mouse.down();
  await page.mouse.move(group.x + 75, group.y + 30, { steps: 15 });
  await page.mouse.up();
  await expect.poll(async () => (await first.boundingBox())?.x).toBeGreaterThan(a.x + 30);
  await page.getByRole('button', { name: '撤销', exact: true }).click();
  await expect.poll(async () => Math.abs(((await first.boundingBox())?.x ?? 0) - a.x)).toBeLessThan(2);
  await expect(handle).toBeVisible();
  const sidebar = page.getByRole('complementary', { name: '画布侧栏' });
  const folder = sidebar.getByRole('button', { name: '未命名分组', exact: true });
  await folder.click();
  await expect(folder).toHaveAttribute('aria-expanded', 'false');
  await expect(sidebar.getByRole('button', { name: '汇报中的重复整理' })).toHaveCount(0);
  await sidebar.getByLabel('搜索图层').fill('汇报中的重复整理');
  await expect(sidebar.getByRole('button', { name: '汇报中的重复整理' })).toBeVisible();
});

test('F filters to related cards and the toolbar restores and zooms the canvas', async ({ page }) => {
  await page.goto('/#/resume');
  const origin = page.locator('.react-flow__node[data-id="U07"]');
  const related = page.locator('.react-flow__node[data-id="C01"]');
  const unrelated = page.locator('.react-flow__node[data-id="Q01"]');
  await origin.locator('strong').click();
  await page.keyboard.press('f');
  await expect(related).toBeVisible();
  await expect(unrelated).toHaveCount(0);
  await page.getByRole('button', { name: '适应画布', exact: true }).click();
  await expect(unrelated).toBeVisible();
  const width = await origin.evaluate((element) => element.getBoundingClientRect().width);
  await page.getByRole('button', { name: '放大', exact: true }).click();
  await expect.poll(() => origin.evaluate((element) => element.getBoundingClientRect().width)).toBeGreaterThan(width);
});

test('multi-selection reports mixed values and applies a change to every card', async ({ page }) => {
  await page.goto('/#/resume');
  const sidebar = page.getByRole('complementary', { name: '画布侧栏' });
  await sidebar.getByRole('button', { name: '汇报中的重复整理', exact: true }).click();
  await sidebar.getByRole('button', { name: '现有模板已经足够', exact: true }).click({ modifiers: ['Shift'] });
  const inspector = page.getByRole('complementary', { name: '卡片属性' });
  await expect(inspector.getByText('已选 2 张卡片 · 修改会同时应用')).toBeVisible();
  const width = inspector.getByRole('textbox', { name: '卡宽（画布单位）' });
  await expect(width).toHaveAttribute('placeholder', '多个值');
  await width.fill('300');
  await width.blur();
  await expect(page.locator('.react-flow__node[data-id="U07"]')).toHaveCSS('width', '300px');
  await expect(page.locator('.react-flow__node[data-id="U05"]')).toHaveCSS('width', '300px');
  await inspector.getByRole('combobox', { name: '显示方式' }).selectOption('code');
  await expect(page.locator('.react-flow__node[data-id="U07"] pre code')).toBeVisible();
  await expect(page.locator('.react-flow__node[data-id="U05"] pre code')).toBeVisible();
});

test('low-performance mode drops heavy paint and survives reload', async ({ page }) => {
  await page.goto('/#/resume');
  await page.getByRole('button', { name: '打开命令面板' }).click();
  const search = page.getByRole('combobox', { name: '搜索命令' });
  await search.fill('低性能');
  await page.getByRole('option', { name: /切换低性能模式/ }).click();
  const surface = page.locator('[data-testid="canvas-surface"]');
  await expect(surface).toHaveAttribute('data-perf', 'low');
  await expect(page.locator('.canvas-card').first()).toHaveCSS('box-shadow', 'none');

  await page.reload();
  await expect(surface).toHaveAttribute('data-perf', 'low');

  await page.getByRole('button', { name: '打开命令面板' }).click();
  await page.getByRole('combobox', { name: '搜索命令' }).fill('低性能');
  await page.getByRole('option', { name: /切换低性能模式/ }).click();
  await expect(surface).not.toHaveAttribute('data-perf', 'low');
});
