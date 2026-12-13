import { expect, test, type Page } from '@playwright/test';

test.describe.configure({ timeout: 150_000 });

async function uploadWideImage(page: Page) {
  await page.getByLabel('上传图片或附件').evaluate((element) => {
    const canvas = document.createElement('canvas');
    canvas.width = 1600;
    canvas.height = 400;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#9b4335';
    context.fillRect(0, 0, 1600, 400);
    context.fillStyle = '#fffefa';
    context.font = '64px serif';
    context.fillText('宽图 1600×400', 60, 230);
    return new Promise((resolve) => canvas.toBlob((blob) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([blob!], 'wide.png', { type: 'image/png' }));
      const input = element as HTMLInputElement;
      input.files = transfer.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      resolve(true);
    }, 'image/png'));
  });
  await expect(page.getByRole('complementary', { name: '卡片属性' }).getByText(/wide\.png/)).toBeVisible();
}

/**
 * Edge states the happy-path suite does not reach: long text, a 1600px image,
 * an archived reference, a missing image blob, a failing IndexedDB, and the
 * reader page at its two narrowest widths.
 */
test('edge states stay readable and block publishing safely', async ({ page, context }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#/resume');
  const sidebar = page.getByRole('complementary', { name: '画布侧栏' });
  await sidebar.getByRole('button', { name: '减少机械重复，不替代思考', exact: true }).click();
  const body = page.getByRole('complementary', { name: '卡片属性' }).getByRole('textbox', { name: '正文', exact: true });
  await body.fill('长文走查：同一段判断需要在读者页里连续阅读，不能被卡片截断，也不能把版面撑破。'.repeat(24)
    + ' https://example.org/' + 'verylongsegment'.repeat(12));
  await body.blur();

  await page.getByRole('button', { name: 'Aurea 成果', exact: true }).click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'test-results/walk-long-1440.png' });
  const reportScroll = page.locator('.catena-report-scroll');
  expect(await reportScroll.evaluate((node) => node.scrollWidth - node.clientWidth),
    'long text must not overflow the report horizontally').toBeLessThanOrEqual(1);

  await page.getByRole('button', { name: '画布', exact: true }).click();
  await sidebar.getByRole('button', { name: '减少机械重复，不替代思考', exact: true }).click();
  await uploadWideImage(page);
  await page.getByTestId('projection-open').click();
  const projection = page.getByRole('complementary', { name: '同源表达预览' });
  await projection.getByRole('combobox', { name: '表达类型' }).selectOption('image');
  await projection.getByRole('button', { name: '加入章节' }).click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'test-results/walk-wide-1440.png' });
  expect(await reportScroll.evaluate((node) => node.scrollWidth - node.clientWidth),
    'a 1600px image must not overflow the paper').toBeLessThanOrEqual(1);

  await page.getByRole('button', { name: '预览与发布', exact: true }).click();
  const required = page.getByRole('group', { name: '必选正文' }).getByRole('checkbox');
  await expect(required.first()).toBeVisible();
  for (const box of await required.all()) if (!(await box.isChecked())) await box.check();
  await expect(page.getByRole('button', { name: '确认并冻结发布' })).toBeEnabled({ timeout: 15_000 });
  await page.getByRole('button', { name: '确认并冻结发布' }).click();
  await expect(page.getByText('已冻结 V1')).toBeVisible();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: '下载 HTML', exact: true }).click()
  ]);
  const readerPath = testInfo.outputPath('walk-reader.html');
  await download.saveAs(readerPath);

  const reader = await context.newPage();
  const fileUrl = 'file:///' + readerPath.replaceAll('\\', '/');
  await reader.setViewportSize({ width: 320, height: 780 });
  await reader.goto(fileUrl);
  await expect(reader.getByRole('heading', { name: '从研究到表达' })).toBeVisible();
  await reader.screenshot({ path: 'test-results/walk-reader-320.png' });
  expect(await reader.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  await reader.setViewportSize({ width: 740, height: 900 });
  await reader.screenshot({ path: 'test-results/walk-reader-740.png' });
  expect(await reader.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  const rendered = await reader.locator('.visual-block img').evaluate((node) => {
    const image = node as HTMLImageElement;
    return { natural: image.naturalWidth / image.naturalHeight, rendered: image.clientWidth / image.clientHeight };
  });
  expect(Math.abs(rendered.natural - rendered.rendered), 'the wide image keeps its aspect ratio').toBeLessThan(0.05);
  await reader.close();

  // Missing image: shorten the body first so the block fits one screenshot,
  // then drop the blob but keep the asset metadata on the revision.
  await page.getByRole('button', { name: '画布', exact: true }).click();
  await page.getByRole('complementary', { name: '画布侧栏' }).getByRole('button', { name: '减少机械重复，不替代思考', exact: true }).click();
  const shortBody = page.getByRole('complementary', { name: '卡片属性' }).getByRole('textbox', { name: '正文', exact: true });
  await shortBody.fill('图片缺失时，正文仍然可读。');
  await shortBody.blur();
  await page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('CatenaLocalDB');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = database.transaction('assets', 'readwrite');
      tx.objectStore('assets').clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    database.close();
  });
  await page.reload();
  await page.getByRole('button', { name: 'Aurea 成果', exact: true }).click();
  const imageBlock = page.locator('.catena-report-block').filter({ has: page.locator('.block-image') });
  await imageBlock.scrollIntoViewIfNeeded();
  await expect(imageBlock.getByText('暂无可预览图片')).toBeVisible();
  await imageBlock.screenshot({ path: 'test-results/walk-missing-image.png' });

  await page.getByRole('button', { name: '画布', exact: true }).click();
  await page.getByRole('complementary', { name: '画布侧栏' }).getByRole('button', { name: '减少机械重复，不替代思考', exact: true }).click();
  await page.getByRole('button', { name: '归档所选卡片' }).click();
  await page.getByRole('button', { name: '确认归档' }).click();
  await page.getByRole('button', { name: 'Aurea 成果', exact: true }).click();
  await page.waitForTimeout(300);
  await expect(page.locator('.catena-reference-missing').first()).toBeVisible();
  await page.screenshot({ path: 'test-results/walk-archived-1440.png' });

  await page.getByRole('button', { name: '预览与发布', exact: true }).click();
  await page.waitForTimeout(300);
  await expect(page.getByText('已归档 · 阻断发布').first()).toBeVisible();
  await expect(page.getByRole('button', { name: '确认并冻结发布' })).toBeDisabled();
  await page.screenshot({ path: 'test-results/walk-archived-publish.png' });

  await page.addInitScript(() => {
    indexedDB.open = () => { throw new DOMException('走查：存储不可用', 'InvalidStateError'); };
  });
  await page.goto('about:blank');
  await page.goto('/#/resume');
  await expect(page.getByText('存储异常', { exact: true })).toBeVisible();
  await expect(page.getByTestId('storage-banner')).toContainText('本地保存失败');
  await page.screenshot({ path: 'test-results/walk-storage-error.png' });
});
