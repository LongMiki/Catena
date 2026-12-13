import { expect, test, type Download, type Page } from '@playwright/test';

async function downloadText(download: Download) {
  const stream = await download.createReadStream();
  if (!stream) throw new Error('下载文件不可读');
  const decoder = new TextDecoder();
  let text = '';
  for await (const chunk of stream) text += decoder.decode(chunk, { stream: true });
  return text + decoder.decode();
}

async function approveRequired(page: Page) {
  const required = page.getByRole('group', { name: '必选正文' }).getByRole('checkbox');
  await expect(required.first()).toBeVisible();
  for (const box of await required.all()) await box.check();
}

async function setImage(page: Page) {
  await page.getByLabel('上传图片或附件').evaluate((element) => {
    const data = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aK6kAAAAASUVORK5CYII='), (value) => value.charCodeAt(0));
    const transfer = new DataTransfer();
    transfer.items.add(new File([data], 'release-image.png', { type: 'image/png' }));
    const input = element as HTMLInputElement;
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await expect(page.getByRole('complementary', { name: '卡片属性' }).getByText(/release-image.png/)).toBeVisible();
}

test('approval gates required, private and historical content and freezes an offline image release', async ({ page, context }, testInfo) => {
  await page.goto('/#/resume');
  const layers = page.getByRole('complementary', { name: '画布侧栏' });
  await layers.getByRole('button', { name: '汇报中的重复整理', exact: true }).click();
  const evidenceBody = page.getByRole('complementary', { name: '卡片属性' }).getByRole('textbox', { name: '正文', exact: true });
  const anchor = await evidenceBody.inputValue();
  await evidenceBody.fill('当前依据的新修订');
  await evidenceBody.blur();
  await layers.getByRole('button', { name: '减少机械重复，不替代思考', exact: true }).click();
  await setImage(page);
  await page.getByRole('button', { name: '预览与发布', exact: true }).click();
  const freeze = page.getByRole('button', { name: '确认并冻结发布' });
  const frame = page.frameLocator('iframe[title="脱敏读者预览"]');
  await expect(freeze).toBeDisabled();
  await expect(frame.getByText('正文未批准公开').first()).toBeVisible();
  await expect(frame.locator('body')).not.toContainText('PRIVATE-TEST');
  await approveRequired(page);
  const historic = page.getByRole('checkbox', { name: /批准旧修订 汇报中的重复整理/ });
  await expect(historic).toBeDisabled();
  await page.getByRole('checkbox', { name: '批准 汇报中的重复整理', exact: true }).check();
  await expect(frame.getByText('关联旧修订未公开')).toBeVisible();
  await expect(frame.locator('body')).not.toContainText(anchor);
  await historic.check();
  await frame.getByText('来源于 · 汇报中的重复整理', { exact: true }).click();
  await expect(frame.getByText(anchor, { exact: true })).toBeVisible();
  await freeze.click();
  await expect(page.getByText('已冻结 V1')).toBeVisible();

  const [htmlFile] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '下载 HTML', exact: true }).click()]);
  const html = await downloadText(htmlFile);
  expect(html).toContain('data:image/png;base64,');
  expect(html).toContain(anchor);
  expect(html).not.toContain('PRIVATE-TEST');
  expect(html).not.toContain('现有替代方式可行');
  const artifactPath = testInfo.outputPath('Aurea-V1.html');
  await htmlFile.saveAs(artifactPath);
  const reader = await context.newPage();
  await context.setOffline(true);
  try {
    await reader.goto((artifactPath.startsWith('/') ? 'file://' : 'file:///') + artifactPath.replaceAll('\\', '/'));
    await expect(reader.getByRole('heading', { name: '从研究到表达' })).toBeVisible();
    await expect(reader.getByRole('img', { name: 'release-image.png' }).first()).toBeVisible();
    await reader.getByText('来源于 · 汇报中的重复整理', { exact: true }).click();
    await expect(reader.getByText(anchor, { exact: true })).toBeVisible();
  } finally {
    await reader.close();
    await context.setOffline(false);
  }
  const [jsonFile] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '下载精选 JSON' }).click()]);
  const json = JSON.parse(await downloadText(jsonFile));
  expect(json.cards.map((card: { id: string }) => card.id)).toEqual(expect.arrayContaining(['C01', 'U07']));
  expect(json.cards.map((card: { id: string }) => card.id)).not.toContain('U05');

  await page.getByRole('button', { name: '返回 Aurea 草稿' }).click();
  await page.getByRole('button', { name: '撤销', exact: true }).click();
  await page.reload();
  await page.getByRole('button', { name: '项目文件', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '项目文件' });
  const [afterUndo] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: '下载 V1 HTML' }).click()]);
  expect(await downloadText(afterUndo)).toBe(html);
});

test('private and archived direct references are disabled and block publication', async ({ page }) => {
  await page.goto('/#/resume');
  const layers = page.getByRole('complementary', { name: '画布侧栏' });
  const inspector = page.getByRole('complementary', { name: '卡片属性' });
  await layers.getByRole('button', { name: '减少机械重复，不替代思考', exact: true }).click();
  await inspector.getByRole('button', { name: '归档所选卡片' }).click();
  await page.getByTestId('archive-confirmation').getByRole('button', { name: '确认归档' }).click();
  await layers.getByRole('button', { name: /私人备忘/ }).click();
  await inspector.getByRole('button', { name: '转换表达' }).click();
  await page.getByRole('button', { name: '加入章节', exact: true }).click();
  await page.getByRole('button', { name: '预览与发布', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: '批准 私人备忘' })).toBeDisabled();
  await expect(page.getByRole('checkbox', { name: '批准 减少机械重复，不替代思考' })).toBeDisabled();
  await expect(page.getByText('请在草稿中移除或修复被阻断的正文引用。')).toBeVisible();
  await expect(page.getByRole('button', { name: '确认并冻结发布' })).toBeDisabled();
  await expect(page.frameLocator('iframe[title="脱敏读者预览"]').locator('body')).not.toContainText('PRIVATE-TEST');
});

test('private ZIP restores images, private workspace and published bytes as a separate local project', async ({ page }, testInfo) => {
  await page.goto('/#/resume');
  await page.getByRole('complementary', { name: '画布侧栏' }).getByRole('button', { name: '减少机械重复，不替代思考', exact: true }).click();
  const revisionCount=page.getByText(/· \d+ 个修订/).first();
  const revisions=await revisionCount.innerText();
  await page.getByLabel('显示方式').selectOption('code');
  await expect(revisionCount).toHaveText(revisions);
  await setImage(page);
  await page.getByRole('button', { name: '预览与发布', exact: true }).click();
  await approveRequired(page);
  await page.getByRole('button', { name: '确认并冻结发布' }).click();
  await expect(page.getByText('已冻结 V1')).toBeVisible();
  await page.getByRole('button', { name: '项目文件', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '项目文件' });
  const [backup] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: '下载完整私有备份 ZIP' }).click()]);
  const file = testInfo.outputPath('private-backup.zip');
  await backup.saveAs(file);
  await dialog.getByRole('button', { name: '新建空白项目' }).click();
  await expect(dialog.getByText('未命名项目', { exact: true })).toBeVisible();
  await dialog.getByLabel('选择备份 ZIP').evaluate((element) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File(['无效 ZIP'], 'invalid.zip', { type: 'application/zip' }));
    const input = element as HTMLInputElement;
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await dialog.getByRole('button', { name: '校验并恢复备份' }).click();
  await expect(dialog.getByRole('alert')).toContainText('备份文件损坏');
  await expect(dialog.getByText('未命名项目', { exact: true })).toBeVisible();
  await dialog.getByLabel('选择备份 ZIP').setInputFiles(file);
  await dialog.getByRole('button', { name: '校验并恢复备份' }).click();
  await expect(dialog.getByText('备份已恢复为独立的本地项目')).toBeVisible();
  const [restored]=await Promise.all([page.waitForEvent('download'),dialog.getByRole('button',{name:'下载 V1 HTML'}).click()]);
  const html=await downloadText(restored);
  expect(html).not.toContain('displayFormat');
  expect(html).not.toContain('PRIVATE-TEST');
  await expect(dialog.getByRole('button', { name: '下载 V1 HTML' })).toBeVisible();
  await dialog.getByRole('button', { name: '关闭项目文件' }).click();
  await expect(page.locator('.react-flow__node[data-id="C01"] [data-content-format]')).toHaveAttribute('data-content-format','code');
  await expect(page.locator('.react-flow__node[data-id="C01"] img')).toHaveAttribute('src', /^data:image\/png;base64,/);
  await expect(page.locator('.react-flow__node[data-id="PVT"]')).toContainText('PRIVATE-TEST');
});

test('storage failure offers an emergency private JSON when IndexedDB is unavailable', async ({ page }) => {
  await page.addInitScript(() => {
    indexedDB.open = () => { throw new DOMException('测试：存储不可用', 'InvalidStateError'); };
  });
  await page.goto('/#/resume');
  await expect(page.getByText('存储异常', { exact: true })).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '应急导出私有数据' }).click()]);
  expect(download.suggestedFilename()).toContain('.json');
  expect(await downloadText(download)).toContain('PRIVATE-TEST');
  await expect(page.locator('.catena-storage-notice')).toContainText('JSON 不含附件二进制');
});

test('an imported SVG path can be approved and frozen into the offline HTML figure', async ({ page }) => {
  await page.goto('/#/resume');
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="50"><path d="M0 0 H80 V50 H0 Z" fill="#efe4c9" stroke="#45463e" stroke-width="2"/></svg>';
  // @ts-expect-error Node's Buffer exists in the Playwright runner.
  await page.getByTestId('svg-vector-input').setInputFiles({ name: 'imported-figure.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg) });
  const layers = page.getByRole('complementary', { name: '画布侧栏' });
  await layers.getByRole('button', { name: '汇报中的重复整理', exact: true }).click();
  await layers.getByRole('button', { name: 'imported-figure', exact: true }).click({ modifiers: ['Shift'] });
  await page.getByRole('complementary', { name: '混合选区' }).getByTestId('projection-add').click();
  await page.getByRole('button', { name: '预览与发布', exact: true }).click();
  await page.getByRole('checkbox', { name: /imported-figure/ }).check();
  await approveRequired(page);
  await page.getByRole('button', { name: '确认并冻结发布' }).click();
  await expect(page.getByText('已冻结 V1')).toBeVisible();
  const [htmlFile] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '下载 HTML', exact: true }).click()]);
  const html = await downloadText(htmlFile);
  expect(html).toContain('data:image/png;base64,');
  expect(html).not.toContain('PRIVATE-TEST');
});
