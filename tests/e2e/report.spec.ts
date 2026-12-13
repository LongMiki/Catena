import { expect, test, type Locator } from '@playwright/test';

async function edit(field: Locator, value: string) {
  await field.fill(value);
  await field.blur();
}

test('Aurea edits paper and inspector fields in both directions, then centers an original card and refreshes both live references', async ({ page }) => {
  await page.goto('/#/resume');
  await page.getByRole('button', { name: 'Aurea 成果', exact: true }).click();
  const paper = page.locator('.catena-report-paper');
  const document = page.getByRole('complementary', { name: 'Aurea 文档属性' });
  await edit(paper.getByRole('textbox', { name: '草稿文档标题' }), '研究成果 · 修订');
  await expect(document.getByRole('textbox', { name: '文档标题', exact: true })).toHaveValue('研究成果 · 修订');
  await edit(document.getByRole('textbox', { name: '导语', exact: true }), '在检查器编辑的导语');
  await expect(paper.getByRole('textbox', { name: '草稿导语' })).toHaveValue('在检查器编辑的导语');
  await edit(paper.getByRole('textbox', { name: '草稿章节标题 · 01 / 研究发现' }), '01 / 研究证据');
  await expect(document.getByRole('textbox', { name: '章节标题 · 01 / 研究证据' })).toHaveValue('01 / 研究证据');
  const reading = paper.locator('#section-S1 .catena-report-block').filter({ has: page.locator('.block-reading') });
  const caption = reading.getByRole('textbox', { name: '草稿读者说明' });
  await edit(caption, '纸面读者说明');
  const blockInspector = page.getByRole('complementary', { name: '表达块属性' });
  await expect(blockInspector.getByRole('textbox', { name: '读者说明', exact: true })).toHaveValue('纸面读者说明');
  await edit(blockInspector.getByRole('textbox', { name: '读者说明', exact: true }), '检查器读者说明');
  await expect(caption).toHaveValue('检查器读者说明');

  await reading.getByRole('button', { name: '原卡', exact: true }).click();
  const node = page.locator('.react-flow__node[data-id="C01"]');
  await expect(node.locator('.canvas-card')).toHaveClass(/is-selected/);
  await expect.poll(async () => {
    const card = await node.boundingBox();
    const canvas = await page.locator('.canvas-surface').boundingBox();
    return card && canvas ? Math.abs(card.x + card.width / 2 - canvas.x - canvas.width / 2) : Infinity;
  }).toBeLessThan(10);
  const cards = page.getByRole('complementary', { name: '卡片属性' });
  const text = cards.getByRole('textbox', { name: '正文', exact: true });
  await expect(text).toHaveValue('需要验证同一组材料能否直接服务于研究、比较与成果表达。');
  await edit(text, '新修订 · 同一正文仅修改一次');
  await page.getByRole('button', { name: 'Aurea 成果', exact: true }).click();
  await expect(paper.getByText('新修订 · 同一正文仅修改一次', { exact: true })).toHaveCount(2);
  await expect(caption).toHaveValue('检查器读者说明');
});

test('Aurea reorders and moves blocks, searches replacement references, and removal preserves the cards', async ({ page }) => {
  await page.goto('/#/resume');
  await page.getByRole('button', { name: 'Aurea 成果', exact: true }).click();
  const s1 = page.locator('#section-S1');
  const s2 = page.locator('#section-S2');
  const evidence = page.locator('.catena-report-block').filter({ has: page.locator('.block-evidence') });
  await s1.getByRole('button', { name: /选择.*依据/ }).click();
  const inspector = page.getByRole('complementary', { name: '表达块属性' });
  await inspector.getByRole('button', { name: '上移', exact: true }).click();
  await expect(s1.locator('.catena-report-block').first().locator('.block-evidence')).toHaveCount(1);
  await inspector.getByRole('button', { name: '下移', exact: true }).click();
  await expect(s1.locator('.catena-report-block').last().locator('.block-evidence')).toHaveCount(1);
  await inspector.getByRole('combobox', { name: '移动到章节' }).selectOption('S2');
  await expect(s2.locator('.catena-report-block.is-selected .block-evidence')).toHaveCount(1);
  await inspector.getByText('调整引用对象', { exact: true }).click();
  await inspector.getByRole('textbox', { name: '搜索可引用卡片' }).fill('不同受众');
  await inspector.getByRole('checkbox', { name: '不同受众的阅读深度' }).check();
  await inspector.getByRole('checkbox', { name: '减少机械重复，不替代思考' }).uncheck();
  await inspector.getByRole('button', { name: '应用引用' }).click();
  await expect(evidence.getByText('不同受众的阅读深度', { exact: true })).toBeVisible();
  await inspector.getByRole('button', { name: '移除表达块' }).click();
  await expect(evidence).toHaveCount(0);
  await page.getByRole('button', { name: '画布', exact: true }).click();
  await expect(page.locator('.react-flow__node[data-id="U09"]')).toBeVisible();
});

test('comparison choice and per-option evaluations render, provenance flags drift, and image layouts resolve source images', async ({ page }) => {
  await page.goto('/#/resume');
  await page.getByRole('button', { name: 'Aurea 成果', exact: true }).click();
  const compare = page.locator('.catena-report-block').filter({ has: page.locator('.block-compare') });
  await compare.getByRole('button', { name: /选择.*比较/ }).click();
  const inspector = page.getByRole('complementary', { name: '表达块属性' });
  await inspector.getByRole('combobox', { name: '暂定选中方案' }).selectOption('B01');
  await edit(inspector.getByRole('textbox', { name: '共同评价准则' }), '编辑与复用总成本');
  await edit(inspector.getByRole('textbox', { name: '方案 A 评价' }), '独立维护成本高');
  await edit(inspector.getByRole('textbox', { name: '方案 B 评价' }), '源卡复用便捷');
  await edit(inspector.getByRole('textbox', { name: '决定理由' }), '下一轮优先试用 B');
  await expect(compare.locator('.catena-option.is-chosen')).toContainText('方案 B · 暂定选中');
  await expect(compare).toContainText('编辑与复用总成本');
  await expect(compare).toContainText('独立维护成本高');
  await expect(compare).toContainText('源卡复用便捷');
  await expect(compare).toContainText('下一轮优先试用 B');

  const evidence = page.locator('.catena-report-block .block-evidence');
  await expect(evidence.getByRole('heading', { name: '来源于' })).toBeVisible();
  await expect(evidence.getByRole('heading', { name: '支持', exact: true })).toBeVisible();
  await expect(evidence.getByRole('heading', { name: /反驳/ })).toBeVisible();
  const origin = evidence.locator('.branch-derived_from');
  await origin.getByRole('button', { name: '原卡' }).click();
  const cardEditor = page.getByRole('complementary', { name: '卡片属性' });
  const bodyField = cardEditor.getByRole('textbox', { name: '正文', exact: true });
  const original = await bodyField.inputValue();
  await edit(bodyField, '更新证据');
  await cardEditor.getByLabel('上传图片或附件').evaluate((element) => {
    const bytes = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aK6kAAAAASUVORK5CYII='), (value) => value.charCodeAt(0));
    const transfer = new DataTransfer();
    transfer.items.add(new File([bytes], 'source.png', { type: 'image/png' }));
    const input = element as HTMLInputElement;
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await expect(cardEditor.getByText(/source.png/)).toBeVisible();
  await cardEditor.getByRole('button', { name: '转换表达' }).click();
  const projection = page.getByRole('complementary', { name: '同源表达预览' });
  await projection.getByRole('combobox', { name: '表达类型' }).selectOption('image');
  await projection.getByRole('button', { name: '加入章节' }).click();
  await expect(page.locator('.catena-report-block .block-image').getByRole('img', { name: 'source.png' })).toBeVisible();
  await expect(origin).toContainText('源卡已更新');
  await origin.locator('summary').click();
  await expect(origin).toContainText(original);
});

test('hovering a reference title previews its source card', async ({ page }) => {
  await page.goto('/#/resume');
  await page.getByRole('button', { name: 'Aurea 成果', exact: true }).click();
  const heading = page.locator('#section-S1 .catena-reference-heading strong').first();
  await heading.hover();
  const preview = page.getByTestId('hover-preview');
  await expect(preview).toBeVisible();
  await expect(preview).toContainText('个修订');
  await page.mouse.move(4, 4);
  await expect(preview).toHaveCount(0);
});
