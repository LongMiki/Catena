import { expect, test, type Page } from '@playwright/test';

async function blankProject(page: Page) {
  await page.goto('/');
  await page.getByTestId('project-files-open').click();
  await page.getByTestId('project-new').click();
  await expect(page.getByTestId('project-files')).toContainText('空白本地项目已创建');
  await page.getByTestId('project-files-close').click();
  await expect(page.getByRole('region', { name: '空白画布' })).toBeVisible();
}

async function pasteText(page: Page, body: string) {
  await page.evaluate((text) => navigator.clipboard.writeText(text), body);
  await page.getByTestId('canvas-surface').focus();
  await page.keyboard.press('Control+v');
}

test('native paste captures original text, links and images and isolates editor and modal inputs', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await blankProject(page);
  const original = '  访客先找楼层编号  ';
  await pasteText(page, original);
  const inspector = page.getByTestId('workspace-inspector');
  const originalId = (await inspector.getAttribute('data-card-id'))!;
  await expect(page.getByTestId('inspector-card-body')).toHaveValue(original);
  const body = page.getByTestId('inspector-card-body');
  await body.focus();
  await body.selectText();
  await page.evaluate(() => navigator.clipboard.writeText('编辑字段内粘贴'));
  await body.press('Control+v');
  await expect(body).toHaveValue('编辑字段内粘贴');
  await expect(page.locator('.canvas-card')).toHaveCount(1);
  await body.blur();
  await page.getByRole('button', { name: '出处回查' }).last().click();
  await expect(inspector).toContainText('来源未知');
  await inspector.getByRole('button', { name: '关闭属性栏' }).click();

  await page.getByTestId('project-files-open').click();
  const title = page.getByLabel('当前项目名称');
  await title.selectText();
  await page.evaluate(() => navigator.clipboard.writeText('模态内粘贴'));
  await title.press('Control+v');
  await expect(title).toHaveValue('模态内粘贴');
  await expect(page.locator('.canvas-card')).toHaveCount(1);
  await page.getByTestId('project-files-close').click();

  const url = 'https://example.org/research?source=clip';
  await pasteText(page, url);
  await expect(page.locator('.canvas-card.kind-link').getByRole('link', { name: url })).toHaveAttribute('href', url);

  await page.evaluate(async () => {
    const surface = document.createElement('canvas');
    surface.width = 40;
    surface.height = 32;
    const ink = surface.getContext('2d')!;
    ink.fillStyle = '#9b4335';
    ink.fillRect(0, 0, 40, 32);
    const png = await new Promise<Blob | null>((resolve) => surface.toBlob(resolve));
    if (!png) throw new Error('测试图片生成失败');
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
  });
  await page.keyboard.press('Control+v');
  const image = page.locator('.canvas-card.kind-image img');
  await expect(image).toHaveAttribute('src', /^data:image\/png;base64,/);
  const dataUrl = await image.getAttribute('src');
  await expect(page.getByText('已保存', { exact: true })).toBeVisible();
  await page.reload();
  await expect(image).toHaveAttribute('src', dataUrl!);
  await expect(page.locator('.canvas-card.kind-link').getByRole('link', { name: url })).toBeVisible();
  await page.getByTestId(`layer-card-${originalId}`).click();
  await expect(page.getByTestId('inspector-card-body')).toHaveValue('编辑字段内粘贴');
});

test('oversized clipboard files and failed Blob writes give feedback without creating ghost cards', async ({ page }) => {
  await blankProject(page);
  const pasteFile = (size: number) => page.getByTestId('canvas-surface').evaluate((surface, length) => {
    (surface as HTMLElement).focus();
    const transfer = new DataTransfer();
    transfer.items.add(new File([new Uint8Array(length)], '剪贴板附件.png', { type: 'image/png' }));
    surface.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }));
  }, size);
  await pasteFile(3 * 1024 * 1024 + 1);
  await expect(page.getByRole('alert')).toContainText('超过 3 MB');
  await expect(page.locator('.canvas-card')).toHaveCount(0);

  await page.evaluate(() => {
    const add = IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add = function (value, key) {
      if (this.name === 'assets') throw new DOMException('测试附件写入失败', 'QuotaExceededError');
      return add.call(this, value, key);
    };
  });
  await pasteFile(24);
  await expect(page.getByRole('alert')).toContainText('剪贴板附件未能保存');
  await expect(page.locator('.canvas-card')).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('region', { name: '空白画布' })).toBeVisible();
  await page.getByRole('button', { name: '打开示例项目' }).click();
  await expect(page.getByTestId('canvas-card-U07')).toBeVisible();
});

test('archive previews evidence and provenance impact, can be cancelled, and supports restoration', async ({ page }) => {
  await page.goto('/');
  const layer = page.getByTestId('layer-card-U07');
  await layer.click();
  const card = page.getByTestId('canvas-card-U07');
  const inspector = page.getByTestId('workspace-inspector');
  const dialog = page.getByTestId('archive-confirmation');
  await inspector.getByRole('button', { name: '归档所选卡片' }).click();
  await expect(dialog.getByRole('region', { name: '受影响的表达块' })).toContainText('关联依据');
  await expect(dialog.getByRole('region', { name: '受影响的来源关系' })).toContainText('来源于');
  await expect(dialog.getByRole('button', { name: '取消归档' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(card).toBeVisible();
  await page.getByTestId('canvas-surface').focus();
  await page.keyboard.press('Delete');
  await dialog.getByRole('button', { name: '确认归档' }).click();
  await expect(card).toHaveCount(0);
  await page.getByRole('button', { name: '查看归档' }).click();
  await page.getByRole('button', { name: '恢复 汇报中的重复整理' }).click();
  await expect(card).toBeVisible();
  await expect(page.getByText('已保存', { exact: true })).toBeVisible();
  await page.reload();
  await expect(card).toBeVisible();
});

test('a draft write failure keeps pasted text in memory until retry succeeds', async ({ page }) => {
  await blankProject(page);
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (this.name === 'projects') throw new DOMException('测试草稿写入失败', 'QuotaExceededError');
      return original.call(this, value, key);
    };
    window.addEventListener('catena-restore-capture-write', () => { IDBObjectStore.prototype.put = original; }, { once: true });
  });
  await page.getByTestId('canvas-surface').evaluate((surface) => {
    const transfer = new DataTransfer();
    transfer.setData('text/plain', '保存失败后留在内存的原文');
    surface.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }));
  });
  await expect(page.getByText('存储异常', { exact: true })).toBeVisible();
  await expect(page.locator('.canvas-card')).toContainText('保存失败后留在内存的原文');
  await expect(page.getByRole('button', { name: '应急导出私有数据' })).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('catena-restore-capture-write')));
  await page.getByTestId('project-files-open').click();
  await page.getByRole('button', { name: '重试保存' }).click();
  await expect(page.getByTestId('project-files')).toContainText('项目已保存');
  await page.reload();
  await expect(page.locator('.canvas-card')).toContainText('保存失败后留在内存的原文');
});
