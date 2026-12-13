import { expect, test, type Page } from '@playwright/test';

async function projectFiles(page: Page) {
  await page.getByTestId('project-files-open').click();
  return page.getByTestId('project-files');
}

async function openProject(page: Page, title: string) {
  const files = await projectFiles(page);
  await files.getByRole('button', { name: `打开 ${title}`, exact: true }).click();
  await expect(files.getByRole('listitem').filter({ hasText: title })).toHaveAttribute('aria-current', 'true');
  await files.getByTestId('project-files-close').click();
}

async function createProject(page: Page, title: string, color: string) {
  const files = await projectFiles(page);
  await files.getByTestId('project-new').click();
  await expect(files.getByText('空白本地项目已创建')).toBeVisible();
  await files.getByLabel('当前项目名称').fill(title);
  await files.getByRole('button', { name: '重命名', exact: true }).click();
  await expect(files.getByText('项目名称已保存')).toBeVisible();
  await files.getByTestId('project-files-close').click();

  await page.getByTestId('canvas-create-note').click();
  await page.getByTestId('inline-card-title').fill(title + '卡片');
  await page.getByTestId('inline-card-body').fill(title + '正文');
  await page.getByTestId('inline-card-save').click();
  const cardId = (await page.getByTestId('workspace-inspector').getAttribute('data-card-id'))!;
  const filename = title + '.png';
  await page.getByTestId('inspector-card-upload').evaluate(async (element, { filename, color }) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 24;
    const draw = canvas.getContext('2d')!;
    draw.fillStyle = color;
    draw.fillRect(0, 0, 24, 24);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('测试图片生成失败');
    const transfer = new DataTransfer();
    transfer.items.add(new File([blob], filename, { type: 'image/png' }));
    const field = element as HTMLInputElement;
    field.files = transfer.files;
    field.dispatchEvent(new Event('change', { bubbles: true }));
  }, { filename, color });
  const image = page.getByTestId(`canvas-card-${cardId}`).getByRole('img', { name: filename });
  await expect(image).toHaveAttribute('src', /^data:image\/png;base64,/);
  const data = (await image.getAttribute('src'))!;
  await page.getByTestId('projection-open').click();
  await page.getByTestId('projection-add').click();
  await page.getByTestId('mode-publish').click();
  await page.getByTestId(`publish-approve-${cardId}`).check();
  await page.getByTestId('publish-freeze').click();
  await expect(page.getByTestId('publish-latest')).toContainText('已冻结 V1');
  const html = await frozenHtml(page, 'publish-download-html');
  return { cardId, title, filename, data, html };
}

async function frozenHtml(page: Page, buttonId: string) {
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByTestId(buttonId).click()]);
  const stream = await file.createReadStream();
  if (!stream) throw new Error('下载文件不可读');
  const decoder = new TextDecoder();
  let html = '';
  for await (const chunk of stream) html += decoder.decode(chunk, { stream: true });
  return html + decoder.decode();
}

async function verifyProject(page: Page, project: Awaited<ReturnType<typeof createProject>>, body: string) {
  const card = page.getByTestId(`canvas-card-${project.cardId}`);
  await expect(card).toContainText(body);
  await expect(card.getByRole('img', { name: project.filename })).toHaveAttribute('src', project.data);
  await projectFiles(page);
  expect(await frozenHtml(page, 'release-1-download-html')).toBe(project.html);
  await page.getByTestId('project-files-close').click();
}

async function changeBody(page: Page, cardId: string, body: string) {
  await page.getByTestId(`layer-card-${cardId}`).click();
  const editor = page.getByTestId('inspector-card-body');
  await editor.fill(body);
  await editor.blur();
}

test('local projects reopen with their own attachments and frozen history after pending and failed saves', async ({ page }) => {
  await page.goto('/#/resume');
  const a = await createProject(page, '本地甲', '#49736a');
  const b = await createProject(page, '本地乙', '#943d39');
  await openProject(page, a.title);
  await verifyProject(page, a, '本地甲正文');

  // Keep an actual read/write transaction open while the application queues its save and project switch.
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('CatenaLocalDB');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const database = request.result;
      const transaction = database.transaction('projects', 'readwrite');
      const store = transaction.objectStore('projects');
      let released = false;
      window.addEventListener('catena-release-test-save', () => { released = true; }, { once: true });
      transaction.oncomplete = () => database.close();
      transaction.onerror = () => reject(transaction.error);
      function keepAlive() {
        const read = store.get('__test_hold__');
        read.onsuccess = () => { if (!released) keepAlive(); };
      }
      keepAlive();
      resolve();
    };
  }));
  try {
    await changeBody(page, a.cardId, '甲：等待写入的修改');
    await expect(page.getByText('保存中…', { exact: true })).toBeVisible();
    const files = await projectFiles(page);
    await files.getByRole('button', { name: '打开 本地乙' }).click();
    await expect(files.getByText('正在处理项目文件…')).toBeVisible();
    await expect(files.getByRole('listitem').filter({ hasText: '本地甲' })).toHaveAttribute('aria-current', 'true');
  } finally {
    await page.evaluate(() => window.dispatchEvent(new Event('catena-release-test-save')));
  }
  await expect(page.getByTestId('project-files').getByRole('listitem').filter({ hasText: '本地乙' })).toHaveAttribute('aria-current', 'true');
  await page.getByTestId('project-files-close').click();
  await page.reload();
  await verifyProject(page, b, '本地乙正文');
  await openProject(page, a.title);
  await verifyProject(page, a, '甲：等待写入的修改');

  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (this.name === 'projects') throw new DOMException('模拟写入失败', 'QuotaExceededError');
      return put.call(this, value, key);
    };
    window.addEventListener('catena-restore-test-save', () => { IDBObjectStore.prototype.put = put; }, { once: true });
  });
  await changeBody(page, a.cardId, '甲：失败后保留在内存');
  await expect(page.getByText('存储异常', { exact: true })).toBeVisible();
  const files = await projectFiles(page);
  await files.getByRole('button', { name: '打开 本地乙' }).click();
  await expect(files.getByRole('alert')).toContainText('模拟写入失败');
  await expect(files.getByRole('listitem').filter({ hasText: '本地甲' })).toHaveAttribute('aria-current', 'true');
  await page.evaluate(() => window.dispatchEvent(new Event('catena-restore-test-save')));
  await files.getByRole('button', { name: '重试保存' }).click();
  await expect(files.getByRole('status')).toContainText('项目已保存');
  await files.getByTestId('project-files-close').click();
  await openProject(page, b.title);
  await page.reload();
  await verifyProject(page, b, '本地乙正文');
  await openProject(page, a.title);
  await verifyProject(page, a, '甲：失败后保留在内存');
});

test('stale tab cannot overwrite another tab and can keep its draft as an independent local copy', async ({ page, context }) => {
  await page.goto('/#/resume');
  const project = await createProject(page, '冲突项目', '#725986');
  await page.getByTestId('mode-canvas').click();
  const stale = await context.newPage();
  await stale.goto(page.url());
  await expect(stale.getByTestId(`canvas-card-${project.cardId}`)).toContainText('冲突项目正文');
  await changeBody(page, project.cardId, '先保存的内容');
  await expect(page.getByText('已保存', { exact: true })).toBeVisible();
  await changeBody(stale, project.cardId, '后写标签页保留的内容');
  await expect(stale.getByText('保存冲突', { exact: true })).toBeVisible();
  await expect(stale.getByTestId(`canvas-card-${project.cardId}`)).toContainText('后写标签页保留的内容');

  const files = await projectFiles(stale);
  await expect(files.getByText(/此项目已在其他标签页更新/)).toBeVisible();
  await expect(files.getByRole('button', { name: '读取已保存版本' })).toBeDisabled();
  await files.getByRole('button', { name: '另存为独立项目' }).click();
  await expect(files.getByRole('status')).toContainText('已另存为独立项目');
  await expect(files.getByRole('listitem').filter({ hasText: '冲突项目（本地副本）' })).toHaveAttribute('aria-current', 'true');
  await files.getByTestId('project-files-close').click();
  await stale.reload();
  await verifyProject(stale, project, '后写标签页保留的内容');
  await page.reload();
  await verifyProject(page, project, '先保存的内容');
});

test('a legacy project record without a write token opens, accepts edits and retains its release', async ({ page }) => {
  await page.goto('/#/resume');
  const project = await createProject(page, '旧结构项目', '#506771');
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('CatenaLocalDB');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const database = request.result;
      const transaction = database.transaction('projects', 'readwrite');
      const cursor = transaction.objectStore('projects').openCursor();
      cursor.onsuccess = () => {
        const row = cursor.result;
        if (!row) return;
        const { id, data, updatedAt } = row.value;
        row.update({ id, data, updatedAt });
        row.continue();
      };
      transaction.oncomplete = () => { database.close(); resolve(); };
      transaction.onerror = () => { database.close(); reject(transaction.error); };
    };
  }));
  await page.evaluate(() => {
    sessionStorage.removeItem('catena.active-project');
    localStorage.removeItem('catena.active-project');
  });
  await page.reload();
  await expect(page.getByTestId('publish-latest')).toBeVisible();
  await page.getByTestId('mode-canvas').click();
  await verifyProject(page, project, '旧结构项目正文');
  await changeBody(page, project.cardId, '旧结构项目可继续编辑');
  await expect(page.getByText('已保存', { exact: true })).toBeVisible();
  await page.reload();
  await verifyProject(page, project, '旧结构项目可继续编辑');
});

test('Home duplicates blobs and frozen bytes and deletes only the chosen project',async({page},info)=>{
  await page.goto('/#/resume');
  const a=await createProject(page,'独立附件','#506771');
  const original=page.url().split('/p/')[1].split('/')[0];
  await page.getByRole('button',{name:'返回首页'}).click();
  const source=page.locator('.home article').filter({hasText:'独立附件'});
  await source.locator('summary').click();await source.getByText('复制',{exact:true}).click();
  const copy=page.locator('.home article').filter({hasText:'副本'});
  await copy.locator('.home-open').click();
  await verifyProject(page,a,'独立附件正文');
  const duplicate=page.url().split('/p/')[1].split('/')[0];
  expect(duplicate).not.toBe(original);
  await page.getByRole('button',{name:'返回首页'}).click();
  await copy.locator('summary').click();
  page.once('dialog',d=>d.accept());
  const [download]=await Promise.all([page.waitForEvent('download'),copy.getByText('导出私有 ZIP').click()]);
  const file=info.outputPath('private.zip');await download.saveAs(file);
  page.once('dialog',d=>d.dismiss());await copy.getByText('删除').click();await expect(copy).toHaveCount(1);
  page.once('dialog',d=>d.accept());await copy.getByText('删除').click();await expect(copy).toHaveCount(0);
  const counts=await page.evaluate(async id=>{
    const database=await new Promise<IDBDatabase>(resolve=>{
      const req=indexedDB.open('CatenaLocalDB');req.onsuccess=()=>resolve(req.result);
    });
    const results=await Promise.all(['projects','summaries','assets','releases'].map(name=>new Promise<number>(resolve=>{
      const table=database.transaction(name).objectStore(name);
      const req=table.indexNames.contains('projectId')?table.index('projectId').count(id):table.count(id);
      req.onsuccess=()=>resolve(req.result);
    })));
    database.close();return results;
  },duplicate);
  expect(counts).toEqual([0,0,0,0]);
  await source.locator('.home-open').click();await verifyProject(page,a,'独立附件正文');
  await page.getByRole('button',{name:'返回首页'}).click();
  await page.getByLabel('选择私有备份').setInputFiles(file);
  await verifyProject(page,a,'独立附件正文');
});
