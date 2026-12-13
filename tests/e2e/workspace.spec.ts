import { expect, test } from '@playwright/test';

test('layers search selects a card, inspector changes commit on blur, and archive can be restored', async ({ page }) => {
  await page.goto('/#/resume');
  const sidebar = page.getByRole('complementary', { name: '画布侧栏' });
  await sidebar.getByRole('textbox', { name: '搜索图层' }).fill('汇报中的重复整理');
  await sidebar.getByRole('button', { name: '汇报中的重复整理', exact: true }).click();
  const inspector = page.getByRole('complementary', { name: '卡片属性' });
  const body = inspector.getByRole('textbox', { name: '正文', exact: true });
  const original = await body.inputValue();
  await body.fill('第一次输入');
  await body.fill('更新后的原始材料');
  await expect(page.locator('.canvas-card').filter({ hasText: '更新后的原始材料' })).toHaveCount(0);
  await body.blur();
  await expect(page.locator('.canvas-card').filter({ hasText: '更新后的原始材料' })).toHaveCount(1);
  await page.getByRole('button', { name: '撤销', exact: true }).click();
  await expect(body).toHaveValue(original);

  await inspector.getByRole('button', { name: '归档所选卡片' }).click();
  await page.getByTestId('archive-confirmation').getByRole('button', { name: '确认归档' }).click();
  await expect(page.locator('.react-flow__node[data-id="U07"]')).toHaveCount(0);
  await sidebar.getByRole('button', { name: '查看归档' }).click();
  await sidebar.getByRole('button', { name: '恢复 汇报中的重复整理' }).click();
  await expect(page.locator('.react-flow__node[data-id="U07"]')).toBeVisible();
});

test('provenance compares anchored and current revisions and references jump to the live report block', async ({ page }) => {
  await page.goto('/#/resume');
  const sidebar = page.getByRole('complementary', { name: '画布侧栏' });
  await sidebar.getByRole('button', { name: '汇报中的重复整理', exact: true }).click();
  const inspector = page.getByRole('complementary', { name: '卡片属性' });
  const body = inspector.getByRole('textbox', { name: '正文', exact: true });
  const original = await body.inputValue();
  await body.fill('回查对比的当前修订');
  await body.blur();
  await sidebar.getByRole('button', { name: '减少机械重复，不替代思考', exact: true }).click();
  await inspector.getByRole('button', { name: '出处回查' }).click();
  const trace = page.getByRole('complementary', { name: '出处回查' });
  await expect(trace).toContainText(original);
  await expect(trace).toContainText('回查对比的当前修订');
  await expect(trace).toContainText('出处已更新');
  await trace.getByRole('button', { name: '关闭属性栏' }).click();
  await inspector.getByRole('button', { name: '转换表达' }).click();
  const projection = page.getByRole('complementary', { name: '同源表达预览' });
  await projection.getByRole('combobox', { name: '表达类型' }).selectOption('compare');
  await expect(projection.getByRole('button', { name: '加入章节' })).toBeDisabled();
  await projection.getByRole('combobox', { name: '表达类型' }).selectOption('evidence');
  await expect(projection).toContainText('汇报中的重复整理');
  await projection.getByRole('combobox', { name: '目标章节' }).selectOption('S2');
  await projection.getByRole('button', { name: '加入章节' }).click();
  const report = page.getByLabel('Aurea 成果草稿');
  await expect(report.locator('#section-S2 .catena-report-block.is-selected')).toContainText('减少机械重复，不替代思考');

  const block = page.getByRole('complementary', { name: '表达块属性' });
  const heading = block.getByRole('textbox', { name: '表达标题' });
  await heading.fill('测试引用跳转');
  await heading.blur();
  await block.getByRole('button', { name: /原卡/ }).click();
  await inspector.getByRole('button', { name: '引用去向' }).click();
  await page.getByRole('complementary', { name: '引用去向' }).getByRole('button', { name: /测试引用跳转/ }).click();
  await expect(report.locator('#section-S2 .catena-report-block.is-selected')).toContainText('测试引用跳转');
});

test('component drops create a card and real image blobs survive reload with a 3 MB limit', async ({ page }) => {
  await page.goto('/#/resume');
  const sidebar = page.getByRole('complementary', { name: '画布侧栏' });
  await sidebar.getByRole('button', { name: '组件库' }).click();
  const pane = page.locator('.react-flow__pane');
  await sidebar.getByRole('button', { name: '图片', exact: true }).dragTo(pane, { targetPosition: { x: 100, y: 190 } });
  const inspector = page.getByRole('complementary', { name: '卡片属性' });
  await expect(page.locator('.canvas-card.kind-image')).toHaveCount(1);
  const upload = inspector.getByLabel('上传图片或附件');
  const selectFile = (name: string, type: string, data: number | string) => upload.evaluate((element, file) => {
    const bytes = typeof file.data === 'number' ? new Uint8Array(file.data) : Uint8Array.from(atob(file.data), (value) => value.charCodeAt(0));
    const transfer = new DataTransfer();
    transfer.items.add(new File([bytes], file.name, { type: file.type }));
    const input = element as HTMLInputElement;
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, { name, type, data });
  await selectFile('large.bin', 'application/octet-stream', 3 * 1024 * 1024 + 1);
  await expect(inspector.getByRole('alert')).toContainText('3 MB');
  await selectFile('pixel.png', 'image/png', 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aK6kAAAAASUVORK5CYII=');
  await expect(inspector.getByText(/pixel.png/)).toBeVisible();
  await expect(page.getByText('已保存', { exact: true })).toBeVisible();
  await page.reload();
  const image = page.locator('.canvas-card.kind-image img');
  await expect(image).toHaveAttribute('src', /^data:image\/png;base64,/);
});

test('Aurea material library adds by clicking or dropping onto a section', async ({ page }) => {
  await page.goto('/#/resume');
  await page.getByRole('button', { name: 'Aurea 成果', exact: true }).click();
  const sidebar = page.getByRole('complementary', { name: 'Aurea 侧栏' });
  await sidebar.getByRole('button', { name: '可引用材料库' }).click();
  await sidebar.getByRole('button', { name: '加入 汇报中的重复整理' }).click();
  await expect(page.locator('#section-S1 .catena-report-block.is-selected')).toContainText('汇报中的重复整理');
  await sidebar.getByRole('button', { name: /加入 不同受众的阅读深度/ }).dragTo(page.locator('#section-S2 h2'));
  await expect(page.locator('#section-S2 .catena-report-block.is-selected')).toContainText('不同受众的阅读深度');
});
