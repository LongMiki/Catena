import { expect, test, type Locator, type Page } from '@playwright/test';

test.describe.configure({ timeout: 90_000 });

async function edit(field: Locator, value: string) {
  await field.fill(value);
  await field.blur();
}

async function freezeV1(page: Page) {
  await page.getByRole('button', { name: '预览与发布', exact: true }).click();
  const required = page.getByRole('group', { name: '必选正文' }).getByRole('checkbox');
  await expect(required.first()).toBeVisible();
  for (const box of await required.all()) if (!(await box.isChecked())) await box.check();
  await page.getByRole('button', { name: '确认并冻结发布' }).click();
  await expect(page.getByText('已冻结 V1')).toBeVisible();
}

async function openCanvasCard(page: Page, title: string) {
  await page.getByRole('button', { name: '画布', exact: true }).click();
  await page.getByRole('complementary', { name: '画布侧栏' }).getByRole('button', { name: title, exact: true }).click();
  return page.getByRole('complementary', { name: '卡片属性' }).getByRole('textbox', { name: '正文', exact: true });
}

test('review lists the sections and blocks a changed source card reaches', async ({ page }) => {
  await page.goto('/#/resume');
  await freezeV1(page);

  const body = await openCanvasCard(page, '减少机械重复，不替代思考');
  await edit(body, '修订后的核心判断');

  await page.getByTestId('review-open').click();
  const panel = page.getByTestId('review-panel');
  await expect(panel).toBeVisible();
  await expect(page.getByTestId('review-count-cards')).toHaveText('1 张材料有改动');
  await expect(page.getByTestId('review-count-blocks')).toHaveText('2 个表达块受影响');
  await expect(page.getByTestId('review-jump-B1')).toBeVisible();
  await expect(page.getByTestId('review-jump-B2')).toBeVisible();

  await page.getByTestId('review-jump-B1').click();
  await expect(page.getByTestId('review-panel')).toHaveCount(0);
  await expect(page.locator('#section-S1 .catena-report-block').first()).toHaveClass(/is-selected/);
});

test('review surfaces judgements that still cite an older revision and can re-anchor them', async ({ page }) => {
  await page.goto('/#/resume');
  await freezeV1(page);

  const body = await openCanvasCard(page, '汇报中的重复整理');
  await edit(body, '来源在发布之后更新了');

  await page.getByTestId('review-open').click();
  await expect(page.getByTestId('review-count-stale')).toHaveText('1 处仍引用旧修订');
  await expect(page.getByTestId('review-stale-item')).toHaveCount(1);
  await expect(page.getByTestId('review-stale-item')).toContainText('减少机械重复，不替代思考');

  await page.getByTestId('review-reanchor-rel-1').click();
  await expect(page.getByTestId('review-stale-item')).toHaveCount(0);
  await expect(page.getByTestId('review-count-stale')).toHaveText('0 处仍引用旧修订');

  await page.getByTestId('review-close').click();
  await page.getByRole('button', { name: '撤销', exact: true }).first().click();
  await page.getByTestId('review-open').click();
  await expect(page.getByTestId('review-stale-item')).toHaveCount(1);
});

test('review flags author notes until they are confirmed, and remembers it after reload', async ({ page }) => {
  await page.goto('/#/resume');
  await page.getByTestId('review-open').click();
  await expect(page.getByTestId('review-count-notes')).toHaveText('2 条说明待复核');
  await expect(page.getByTestId('review-note-item')).toHaveCount(2);

  await page.getByTestId('review-mark-B1').click();
  await expect(page.getByTestId('review-count-notes')).toHaveText('1 条说明待复核');
  await expect(page.getByTestId('review-note-item')).toHaveCount(1);

  await page.reload();
  await page.getByTestId('review-open').click();
  await expect(page.getByTestId('review-count-notes')).toHaveText('1 条说明待复核');
});

test('review compares the draft with V1 and reports content and scope changes', async ({ page }) => {
  await page.goto('/#/resume');
  await freezeV1(page);

  await page.getByRole('button', { name: 'Aurea 成果', exact: true }).click();
  const reading = page.locator('#section-S1 .catena-report-block').filter({ has: page.locator('.block-reading') });
  await edit(reading.getByRole('textbox', { name: '草稿读者说明' }), 'V2 的读者说明');

  await reading.getByRole('button', { name: '原卡', exact: true }).click();
  const body = page.getByRole('complementary', { name: '卡片属性' }).getByRole('textbox', { name: '正文', exact: true });
  await edit(body, 'V2 的新判断');

  await page.getByTestId('review-open').click();
  const diff = page.getByTestId('review-diff');
  await expect(diff).toContainText('材料已修订 · 减少机械重复，不替代思考');
  await expect(diff).toContainText('读者说明');
  await expect(diff).toContainText('V2 的读者说明');
  await expect(page.getByTestId('review-count-cards')).toHaveText('1 张材料有改动');

  await page.getByTestId('review-close').click();
  await page.getByRole('button', { name: '预览与发布', exact: true }).click();
  await page.getByText(/与 V1 对照/).click();
  await expect(page.getByText(/公开范围变化 2 项/)).toBeVisible();
  await page.getByTestId('publish-open-review').click();
  await expect(page.getByTestId('review-panel')).toBeVisible();
});
