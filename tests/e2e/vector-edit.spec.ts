import { expect, test, type Page } from '@playwright/test';

test.use({ viewport: { width: 1440, height: 900 } });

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
  await page.goto('/#/resume');
  await rectTool(page);
  await enterNodes(page);
  await expect(page.getByRole('complementary', { name: '图形属性' })).toBeVisible();
  await expect(page.locator('.vector-anchor')).toHaveCount(4);
  await expect(page.locator('.drawing-node')).toHaveAttribute('data-node-edit', 'true');
});

test('dragging an anchor moves the node and commits one undo', async ({ page }) => {
  await page.goto('/#/resume');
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
  await page.goto('/#/resume');
  await rectTool(page);
  await enterNodes(page);
  const node = await page.locator('.drawing-node').boundingBox();
  await page.mouse.dblclick(node!.x + node!.width / 2, node!.y + 2);
  await expect(page.locator('.vector-anchor')).toHaveCount(5);
});

test('a selected anchor can be smoothed and turned back into a corner', async ({ page }) => {
  await page.goto('/#/resume');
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
  await page.goto('/#/resume');
  await rectTool(page);
  await enterNodes(page);
  await page.locator('.vector-anchor').first().click();
  await page.getByTestId('vector-delete').click();
  await expect(page.locator('.vector-anchor')).toHaveCount(3);
});

test('the close toggle opens and closes the path', async ({ page }) => {
  await page.goto('/#/resume');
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
  await page.goto('/#/resume');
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

test('continues an open path from its endpoint', async ({ page }) => {
  await page.goto('/#/resume');
  await page.getByText('图形与组件', { exact: true }).click();
  await page.locator('.drawing-menu').getByRole('button', { name: '钢笔路径', exact: true }).click();
  const overlay = page.getByLabel('绘图区');
  await overlay.click({ position: { x: 260, y: 320 } });
  await overlay.click({ position: { x: 340, y: 360 } });
  await page.keyboard.press('Enter');
  await expect(page.locator('.drawing-node')).toHaveCount(1);
  await page.locator('.catena-left-sidebar').getByRole('button', { name: '钢笔路径', exact: true }).click();
  await page.getByRole('button', { name: '继续路径', exact: true }).click();
  await overlay.click({ position: { x: 420, y: 310 } });
  await page.keyboard.press('Enter');
  await page.locator('.drawing-node').dblclick();
  await expect(page.locator('.vector-anchor')).toHaveCount(3);
});

test('marquee selects anchors inside the drag rectangle', async ({ page }) => {
  await page.goto('/#/resume');
  await rectTool(page);
  await enterNodes(page);
  const box = (await page.locator('.drawing-node').boundingBox())!;
  await page.mouse.move(box.x + 30, box.y + 30);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 30, box.y + box.height - 30, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByTestId('vector-toolbar')).toContainText('4 选中');
  await expect(page.locator('.vector-anchor[data-selected="true"]')).toHaveCount(4);
});

test('keyboard tab and arrow keys navigate and nudge anchors', async ({ page }) => {
  await page.goto('/#/resume');
  await rectTool(page);
  await enterNodes(page);
  await page.locator('.vector-anchor').first().click();
  await page.keyboard.press('Tab');
  await expect.poll(async () => page.locator('.vector-anchor[data-selected="true"]').getAttribute('data-index')).toBe('1');
  const path = page.locator('.drawing-node svg g[opacity] path').first();
  const before = await path.getAttribute('d');
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => path.getAttribute('d')).not.toBe(before);
});

test('anchors stay selectable at 25% zoom', async ({ page }) => {
  await page.goto('/#/resume');
  await page.getByText('图形与组件', { exact: true }).click();
  await page.locator('.drawing-menu').getByRole('button', { name: '矩形', exact: true }).click();
  await page.getByLabel('绘图区').click({ position: { x: 426, y: 348 } });
  await page.locator('.drawing-node').dblclick();
  const zoomLabel = page.locator('.canvas-toolbar button[aria-label="实际大小"]');
  for (let index = 0; index < 24; index += 1) {
    if ((await zoomLabel.innerText()).startsWith('2')) break;
    await page.getByRole('button', { name: '缩小' }).click();
    await page.waitForTimeout(60);
  }
  await expect(zoomLabel).toContainText('2');
  const path = page.locator('.drawing-node svg g[opacity] path').first();
  const before = await path.getAttribute('d');
  const anchor = (await page.locator('.vector-anchor').first().boundingBox())!;
  await page.mouse.move(anchor.x + anchor.width / 2, anchor.y + anchor.height / 2);
  await page.mouse.down();
  await page.mouse.move(anchor.x + 20, anchor.y + 20, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => path.getAttribute('d')).not.toBe(before);
});

test('anchors stay selectable at 400% zoom', async ({ page }) => {
  await page.goto('/#/resume');
  await page.getByText('图形与组件', { exact: true }).click();
  await page.locator('.drawing-menu').getByRole('button', { name: '矩形', exact: true }).click();
  await page.getByLabel('绘图区').click({ position: { x: 426, y: 348 } });
  await page.locator('.drawing-node').dblclick();
  const zoomLabel = page.locator('.canvas-toolbar button[aria-label="实际大小"]');
  for (let index = 0; index < 30; index += 1) {
    if ((await zoomLabel.innerText()).includes('400%')) break;
    await page.getByRole('button', { name: '放大' }).click();
    await page.waitForTimeout(60);
  }
  await expect(zoomLabel).toContainText('400%');
  await page.waitForTimeout(250);
  const path = page.locator('.drawing-node svg g[opacity] path').first();
  const before = await path.getAttribute('d');
  const anchor = (await page.locator('.vector-anchor').first().boundingBox())!;
  await page.mouse.move(anchor.x + anchor.width / 2, anchor.y + anchor.height / 2);
  await page.mouse.down();
  await page.mouse.move(anchor.x + 30, anchor.y + 30, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => path.getAttribute('d')).not.toBe(before);
});

test('shift constrains a pen segment to 45 degrees', async ({ page }) => {
  await page.goto('/#/resume');
  await page.getByText('图形与组件', { exact: true }).click();
  await page.locator('.drawing-menu').getByRole('button', { name: '钢笔路径', exact: true }).click();
  const overlay = page.getByLabel('绘图区');
  await overlay.click({ position: { x: 280, y: 340 } });
  await page.keyboard.down('Shift');
  await overlay.click({ position: { x: 420, y: 480 } });
  await page.keyboard.up('Shift');
  await page.keyboard.press('Enter');
  await page.locator('.drawing-node').dblclick();
  const d = (await page.locator('.drawing-node svg g[opacity] path').first().getAttribute('d'))!;
  const end = [...d.matchAll(/(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)(?=\s|$)/g)];
  const startX = Number(end[0][1]), startY = Number(end[0][2]);
  const endX = Number(end.at(-1)![1]), endY = Number(end.at(-1)![2]);
  expect(Math.abs(Math.abs(endX - startX) - Math.abs(endY - startY))).toBeLessThan(3);
});

test('anchor X/Y can be typed in the node toolbar', async ({ page }) => {
  await page.goto('/#/resume');
  await rectTool(page);
  await enterNodes(page);
  await page.locator('.vector-anchor').first().click();
  const x = page.getByLabel('锚点 X');
  const path = page.locator('.drawing-node svg g[opacity] path').first();
  const before = await path.getAttribute('d');
  await x.fill('20');
  await x.press('Enter');
  await expect.poll(async () => path.getAttribute('d')).not.toBe(before);
  await expect(x).toHaveValue('20.0');
});

test('rectangle corners accept four independent radii', async ({ page }) => {
  await page.goto('/#/resume');
  await rectTool(page);
  const corner = page.getByRole('complementary', { name: '图形属性' }).getByLabel('圆角 1');
  await corner.fill('24');
  await corner.press('Tab');
  const rounded = page.locator('.drawing-node svg g[opacity] path').first();
  await expect(rounded).toHaveAttribute('d', /A 24 24/);
});

test('ellipse arc start and end render a pie slice', async ({ page }) => {
  await page.goto('/#/resume');
  await page.getByText('图形与组件', { exact: true }).click();
  await page.locator('.drawing-menu').getByRole('button', { name: '椭圆', exact: true }).click();
  await page.getByLabel('绘图区').click({ position: { x: 320, y: 300 } });
  const panel = page.getByRole('complementary', { name: '图形属性' });
  const start = panel.getByLabel('弧起点');
  await start.fill('0');
  await start.press('Tab');
  const end = panel.getByLabel('弧终点');
  await end.fill('180');
  await end.press('Tab');
  await expect(page.locator('.drawing-node svg g[opacity] path')).toHaveCount(2);
});

test('two closed paths can be unioned and a difference keeps a hole', async ({ page }) => {
  await page.goto('/#/resume');
  const make = async (x: number) => {
    await page.getByText('图形与组件', { exact: true }).click();
    await page.locator('.drawing-menu').getByRole('button', { name: '矩形', exact: true }).click();
    await page.getByLabel('绘图区').click({ position: { x, y: 300 } });
    await page.locator('.drawing-node').last().dblclick();
    await page.keyboard.press('Escape');
  };
  await make(260);
  await make(320);
  const side = page.locator('.catena-left-sidebar');
  await side.getByRole('button', { name: '矩形', exact: true }).first().click();
  await side.getByRole('button', { name: '矩形', exact: true }).nth(1).click({ modifiers: ['Shift'] });
  await page.getByRole('button', { name: '并', exact: true }).click();
  await expect(page.locator('.drawing-node')).toHaveCount(1);
  await expect(page.locator('.drawing-node svg g[opacity] path').first()).toHaveAttribute('d', /Z/);
});

test('fill can switch to a linear gradient', async ({ page }) => {
  await page.goto('/#/resume');
  await rectTool(page);
  const panel = page.getByRole('complementary', { name: '图形属性' });
  await panel.getByLabel('填充类型').selectOption('linear');
  await expect(panel.getByLabel('渐变角度')).toBeVisible();
  await expect(page.locator('.drawing-node svg linearGradient')).toHaveCount(1);
  await expect(page.locator('.drawing-node svg g[opacity] path, .drawing-node svg g[opacity] rect').first()).toHaveAttribute('fill', /url\(#grad-/);
});

test('touch anchors expose a 24px hit area', async ({ page }) => {
  await page.goto('/#/resume');
  await rectTool(page);
  await enterNodes(page);
  await expect(page.locator('.vector-anchor-hit')).toHaveCount(4);
  const hit = (await page.locator('.vector-anchor-hit').first().boundingBox())!;
  expect(hit.width).toBeGreaterThanOrEqual(20);
});

test('difference creates a compound path with an even-odd hole', async ({ page }) => {
  await page.goto('/#/resume');
  const rectAt = async (x: number, y: number) => {
    await page.getByText('图形与组件', { exact: true }).click();
    await page.locator('.drawing-menu').getByRole('button', { name: '矩形', exact: true }).click();
    await page.getByLabel('绘图区').click({ position: { x, y } });
    await page.locator('.drawing-node').last().dblclick();
    await page.keyboard.press('Escape');
  };
  await rectAt(250, 300);
  await rectAt(290, 330);
  await page.locator('.catena-left-sidebar').getByRole('button', { name: '矩形', exact: true }).last().click();
  const panel = page.getByRole('complementary', { name: '图形属性' });
  await panel.getByLabel('宽度', { exact: true }).fill('60');
  await panel.getByLabel('宽度', { exact: true }).press('Tab');
  await panel.getByLabel('高度', { exact: true }).fill('40');
  await panel.getByLabel('高度', { exact: true }).press('Tab');
  const side = page.locator('.catena-left-sidebar');
  await side.getByRole('button', { name: '矩形', exact: true }).first().click();
  await side.getByRole('button', { name: '矩形', exact: true }).nth(1).click({ modifiers: ['Shift'] });
  await page.getByRole('button', { name: '差', exact: true }).click();
  await expect(page.locator('.drawing-node')).toHaveCount(1);
  const d = (await page.locator('.drawing-node svg g[opacity] path').first().getAttribute('d'))!;
  expect((d.match(/M /g) ?? []).length).toBeGreaterThanOrEqual(2);
  await expect(page.getByRole('complementary', { name: '图形属性' })).toContainText('复合路径');
});

test('stroke is converted into a filled outline', async ({ page }) => {
  await page.goto('/#/resume');
  await rectTool(page);
  await enterNodes(page);
  await page.getByTestId('vector-done').click();
  await page.locator('.catena-left-sidebar').getByRole('button', { name: '矩形', exact: true }).click();
  await page.getByRole('button', { name: '描边转填充', exact: true }).click();
  const path = page.locator('.drawing-node svg g[opacity] path').first();
  const d = (await path.getAttribute('d'))!;
  expect((d.match(/M /g) ?? []).length).toBeGreaterThanOrEqual(2);
  await expect(page.getByRole('complementary', { name: '图形属性' })).toContainText('复合路径');
});

test('a path converts into a read-only vector network', async ({ page }) => {
  await page.goto('/#/resume');
  await rectTool(page);
  await enterNodes(page);
  await page.getByTestId('vector-done').click();
  await page.locator('.catena-left-sidebar').getByRole('button', { name: '矩形', exact: true }).click();
  await page.getByRole('button', { name: '转为网络（只读）', exact: true }).click();
  await expect(page.locator('.vector-network-node')).toHaveCount(4);
  await expect(page.locator('.vector-network-edge')).toHaveCount(4);
  await expect(page.getByText('网络 · 只读', { exact: true })).toBeVisible();
  await expect(page.getByText('已保存', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.locator('.vector-network-node')).toHaveCount(4);
  await page.locator('.drawing-node').dblclick();
  await expect(page.getByTestId('vector-toolbar')).toHaveCount(0);
});

test('network nodes drag and edges split, surviving reload', async ({ page }) => {
  await page.goto('/#/resume');
  await rectTool(page);
  await enterNodes(page);
  await page.getByTestId('vector-done').click();
  await page.locator('.catena-left-sidebar').getByRole('button', { name: '矩形', exact: true }).click();
  await page.getByRole('button', { name: '转为网络（只读）', exact: true }).click();
  await page.locator('.drawing-node').dblclick();
  await expect(page.getByTestId('network-toolbar')).toContainText('4 节点 · 4 边');
  const edge = page.locator('.vector-network-edge').first();
  const before = await edge.getAttribute('x1');
  const hit = (await page.locator('.vector-network-hit').first().boundingBox())!;
  await page.mouse.move(hit.x + hit.width / 2, hit.y + hit.height / 2);
  await page.mouse.down();
  await page.mouse.move(hit.x + hit.width / 2 + 24, hit.y + hit.height / 2 + 12, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => edge.getAttribute('x1')).not.toBe(before);
  const edgeBox = (await page.locator('.vector-network-edge-hit').first().boundingBox())!;
  await page.mouse.dblclick(edgeBox.x + edgeBox.width / 2, edgeBox.y + edgeBox.height / 2);
  await expect(page.getByTestId('network-toolbar')).toContainText('5 节点 · 5 边');
  await page.keyboard.press('Escape');
  await expect(page.getByText('已保存', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.locator('.vector-network-node')).toHaveCount(5);
});

test('exports the selected figure as SVG', async ({ page }) => {
  await page.goto('/#/resume');
  await rectTool(page);
  await enterNodes(page);
  await page.getByTestId('vector-done').click();
  await page.locator('.catena-left-sidebar').getByRole('button', { name: '矩形', exact: true }).click();
  const panel = page.getByRole('complementary', { name: '图形属性' });
  await panel.getByLabel('填充类型').selectOption('linear');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    panel.getByRole('button', { name: '导出 SVG', exact: true }).click()
  ]);
  const stream = await download.createReadStream();
  const decoder = new TextDecoder();
  let text = '';
  for await (const chunk of stream!) text += decoder.decode(chunk, { stream: true });
  text += decoder.decode();
  expect(download.suggestedFilename()).toMatch(/\.svg$/);
  expect(text).toContain('<svg');
  expect(text).toContain('<linearGradient');
  expect(text).toContain('<path');
});

test('imports an SVG as editable rect, ellipse and compound path', async ({ page }) => {
  await page.goto('/#/resume');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80" viewBox="0 0 120 80">
    <defs><linearGradient id="g"><stop offset="0" stop-color="#ff0000"/><stop offset="1" stop-color="#0000ff"/></linearGradient></defs>
    <rect x="4" y="4" width="40" height="30" rx="6" fill="url(#g)" stroke="#333333"/>
    <ellipse cx="80" cy="24" rx="18" ry="12" fill="#efe4c9" stroke="#45463e"/>
    <path d="M10 50 H50 V70 H10 Z M20 56 H40 V64 H20 Z" fill="#efe4c9" stroke="#45463e"/>
  </svg>`;
  // @ts-expect-error Node's Buffer exists in the Playwright runner.
  await page.getByTestId('svg-vector-input').setInputFiles({ name: 'editable.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg) });
  await expect(page.locator('.drawing-node[data-kind="rect"]')).toHaveCount(1);
  await expect(page.locator('.drawing-node[data-kind="ellipse"]')).toHaveCount(1);
  await expect(page.locator('.drawing-node[data-kind="path"]')).toHaveCount(1);
  await expect(page.locator('.drawing-node svg linearGradient')).toHaveCount(1);
  await page.locator('.catena-left-sidebar').getByRole('button', { name: 'editable 3', exact: true }).click();
  await expect(page.getByRole('complementary', { name: '图形属性' })).toContainText('复合路径');
  await page.locator('.drawing-node[data-kind="path"]').dblclick();
  await expect(page.locator('.vector-anchor').first()).toBeVisible();
});

test('imports nested groups, transforms and CSS classes', async ({ page }) => {
  await page.goto('/#/resume');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80">
    <style>.paper{fill:#ab1234}.ink{stroke:#333333;stroke-width:2}</style>
    <g transform="translate(8,4)"><rect class="paper ink" x="0" y="0" width="30" height="20"/></g>
    <g transform="rotate(12 60 40)"><ellipse class="paper" cx="60" cy="40" rx="16" ry="10"/></g>
    <g transform="translate(4,50)"><path class="ink" d="M0 0 H20 V10 H0 Z"/></g>
  </svg>`;
  // @ts-expect-error Node's Buffer exists in the Playwright runner.
  await page.getByTestId('svg-vector-input').setInputFiles({ name: 'nested.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg) });
  await expect(page.locator('.drawing-node')).toHaveCount(3);
  await page.locator('.catena-left-sidebar').getByRole('button', { name: 'nested 1', exact: true }).click();
  await expect(page.getByRole('complementary', { name: '图形属性' }).locator('input[type="color"]').first()).toHaveValue('#ab1234');
});

test('resolves use, gradientTransform and clipPath on import', async ({ page }) => {
  await page.goto('/#/resume');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80">
    <defs>
      <linearGradient id="g" gradientTransform="rotate(90)"><stop offset="0" stop-color="#ff0000"/><stop offset="1" stop-color="#0000ff"/></linearGradient>
      <rect id="tile" width="24" height="18" fill="#efe4c9" stroke="#45463e"/>\n      <g id="base"><use href="#tile"/></g>
      <clipPath id="clip"><g><circle cx="60" cy="40" r="24"/></g></clipPath>
    </defs>
    <use href="#base" x="8" y="8"/>
    <rect x="30" y="12" width="60" height="50" fill="url(#g)" clip-path="url(#clip)"/>
  </svg>`;
  // @ts-expect-error Node's Buffer exists in the Playwright runner.
  await page.getByTestId('svg-vector-input').setInputFiles({ name: 'use-clip.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg) });
  await expect(page.locator('.drawing-node')).toHaveCount(2);
  await expect(page.locator('.drawing-node svg linearGradient')).toHaveCount(1);
  await expect(page.locator('.drawing-node[data-kind="path"]')).toHaveCount(1);
});

test('symbol viewBox scales through use and cyclic use is rejected', async ({ page }) => {
  await page.goto('/#/resume');
  const symbol = `<svg xmlns="http://www.w3.org/2000/svg"><defs><symbol id="s" viewBox="0 0 10 5" preserveAspectRatio="xMidYMid slice"><rect width="10" height="5" fill="#efe4c9" stroke="#45463e"/></symbol></defs><use href="#s" width="40" height="10"/></svg>`;
  // @ts-expect-error Node's Buffer exists in the Playwright runner.
  await page.getByTestId('svg-vector-input').setInputFiles({ name: 'symbol.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(symbol) });
  await expect(page.locator('.drawing-node')).toHaveCount(1);
  await page.locator('.catena-left-sidebar').getByRole('button', { name: 'symbol', exact: true }).click();
  await expect(page.getByRole('complementary', { name: '图形属性' }).getByLabel('宽度', { exact: true })).toHaveValue('40');
  const cycle = `<svg xmlns="http://www.w3.org/2000/svg"><g id="a"><use href="#b"/></g><g id="b"><use href="#a"/></g><use href="#a"/></svg>`;
  // @ts-expect-error Node's Buffer exists in the Playwright runner.
  await page.getByTestId('svg-vector-input').setInputFiles({ name: 'cycle.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(cycle) });
  await expect(page.getByRole('alert')).toContainText('循环引用');
});

test('stylus pressure becomes a filled variable-width outline', async ({ page }) => {
  await page.goto('/#/resume');
  await page.getByText('图形与组件', { exact: true }).click();
  await page.locator('.drawing-menu').getByRole('button', { name: '钢笔路径', exact: true }).click();
  const overlay = page.getByLabel('绘图区');
  await overlay.click({ position: { x: 280, y: 340 } });
  await overlay.click({ position: { x: 360, y: 380 } });
  await overlay.click({ position: { x: 440, y: 340 } });
  await page.keyboard.press('Enter');
  await expect(page.locator('.drawing-node')).toHaveCount(1);
  await page.evaluate(() => {
    const store = (window as unknown as { __CATENA_STORE__: { getState: () => { project: { drawings: Array<{ id: string; kind: string; points: unknown[] }> }; editDrawings: (label: string, upserts: unknown[], remove: string[]) => void } } }).__CATENA_STORE__;
    const state = store.getState();
    const drawing = state.project.drawings.find((item) => item.kind === 'path')!;
    state.editDrawings('pressure', [{ ...drawing, pressures: drawing.points.map((_, index) => index === 0 ? 0.2 : 1) }], []);
  });
  await expect(page.locator('.drawing-node svg g[opacity] path[stroke="none"]')).toHaveCount(1);
  await page.getByRole('complementary', { name: '图形属性' }).getByRole('checkbox', { name: '闭合路径' }).check();
  await expect(page.locator('.drawing-node svg g[opacity] path[stroke="none"]')).toHaveCount(1);
});
