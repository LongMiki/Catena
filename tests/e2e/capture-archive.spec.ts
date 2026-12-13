import { expect, test, type Page } from '@playwright/test';

async function blankProject(page: Page) {
  await page.goto('/#/resume');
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
  await page.goto('/#/resume');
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
  await page.getByTestId('project-files').getByRole('button', { name: '重试保存' }).click();
  await expect(page.getByTestId('project-files')).toContainText('项目已保存');
  await page.reload();
  await expect(page.locator('.canvas-card')).toContainText('保存失败后留在内存的原文');
});

test('drop recognizes Markdown and changing presentation preserves raw text across undo and reload',async({page})=>{
  await blankProject(page);
  const body='# 研究记录\n> <img src=x onerror=alert(1)>';
  await page.getByTestId('canvas-surface').evaluate((el,text)=>{
    const dataTransfer=new DataTransfer();dataTransfer.setData('text/plain',text);
    const b=el.getBoundingClientRect();
    el.dispatchEvent(new DragEvent('drop',{dataTransfer,bubbles:true,cancelable:true,clientX:b.x+160,clientY:b.y+200}));
  },body);
  const content=page.locator('[data-content-format]');
  await expect(content).toHaveAttribute('data-content-format','markdown');
  await expect(content.locator('img')).toHaveCount(0);
  await expect(page.getByTestId('inspector-card-body')).toHaveValue(body);
  await page.getByLabel('显示方式').selectOption('text');
  await expect(content).toHaveText(body);
  await page.getByRole('button',{name:'撤销',exact:true}).click();
  await expect(content).toHaveAttribute('data-content-format','markdown');
  await page.locator('[data-testid^="layer-card-"]').first().click();
  await page.getByLabel('显示方式').selectOption('text');
  await expect(page.getByText('已保存',{exact:true})).toBeVisible();
  await page.reload();
  await expect(content).toHaveAttribute('data-content-format','text');
  await expect(content).toHaveText(body);
});

test('image and bound arrow duplicate together, undo and reopen with matching endpoints',async({page})=>{
  await blankProject(page);
  await page.getByTestId('canvas-surface').evaluate(async el=>{
    const canvas=document.createElement('canvas');canvas.width=80;canvas.height=40;
    canvas.getContext('2d')!.fillRect(0,0,80,40);
    const blob=await new Promise<Blob>(resolve=>canvas.toBlob(b=>resolve(b!)));
    const dataTransfer=new DataTransfer();dataTransfer.items.add(new File([blob],'sample.png',{type:'image/png'}));
    const b=el.getBoundingClientRect();
    el.dispatchEvent(new DragEvent('drop',{dataTransfer,bubbles:true,cancelable:true,clientX:b.x+120,clientY:b.y+120}));
  });
  const images=page.locator('.canvas-card img');
  await expect(images).toBeVisible();
  await page.getByText('图形与组件',{exact:true}).click();
  await page.locator('.drawing-menu').getByRole('button',{name:'箭头',exact:true}).click();
  const cards=page.locator('.react-flow__node-card');
  const b=(await cards.first().boundingBox())!,x=b.x+b.width,y=b.y+b.height/2;
  await page.mouse.move(x+78,y+46);await page.mouse.down();await page.mouse.move(x,y,{steps:5});await page.mouse.up();
  const select=async()=>{
    await page.getByTestId('sidebar-outline').click();
    await page.locator('[data-testid^="layer-card-"]').first().click();
    await page.locator('.catena-left-sidebar').getByRole('button',{name:'箭头',exact:true}).first().click({modifiers:['Shift']});
  };
  await select();await page.keyboard.press('Control+d');await expect(images).toHaveCount(2);
  await page.keyboard.press('Control+z');await expect(images).toHaveCount(1);
  await select();await page.keyboard.press('Control+d');await expect(images).toHaveCount(2);
  await expect(page.getByText('已保存',{exact:true})).toBeVisible();await page.reload();
  await expect(images).toHaveCount(2);
  for(const i of [0,1]){
    const tip=page.locator('.drawing-node').nth(i).locator('svg > g > path').last();
    await expect.poll(async()=>{
      const box=(await cards.nth(i).boundingBox())!;
      const px=await tip.evaluate(el=>new DOMPoint().matrixTransform((el as SVGGraphicsElement).getScreenCTM()!).x);
      return Math.abs(px-box.x-box.width);
    }).toBeLessThan(3);
  }
});

test('Markdown renders safe inline links and lists without loading external images',async({page,context})=>{
  await context.grantPermissions(['clipboard-read','clipboard-write']);
  await blankProject(page);
  await pasteText(page,'**结论**\n1. [依据](https://example.org/)\n2. [危险](javascript:alert)\n- [x] 完成\n![图](https://example.org/a.png)\n\x60\x60\x60js\n<b>文字</b>\n\x60\x60\x60');
  const body=page.locator('[data-content-format="markdown"]');
  await expect(body.locator('strong')).toHaveText('结论');
  await expect(body.locator('ol li')).toHaveCount(2);
  await expect(body.locator('a')).toHaveCount(2);
  await expect(body.locator('a').first()).toHaveAttribute('href','https://example.org/');
  await expect(body.locator('img,b,[href^="javascript:"]')).toHaveCount(0);
  await expect(body.locator('pre')).toHaveText('<b>文字</b>');
});

test('a selected drawing can move behind a card and back above it',async({page,context})=>{
  await context.grantPermissions(['clipboard-read','clipboard-write']);
  await blankProject(page);await pasteText(page,'图层遮挡测试');
  const card=page.locator('.canvas-card');await expect(card).toBeVisible();
  await page.getByText('图形与组件',{exact:true}).click();
  await page.locator('.drawing-menu').getByRole('button',{name:'矩形',exact:true}).click();
  const box=(await card.boundingBox())!;
  const x=box.x+box.width/2,y=box.y+box.height/2;
  await page.mouse.move(x-40,y-30);await page.mouse.down();await page.mouse.move(x+40,y+30);await page.mouse.up();
  const top=()=>page.evaluate(({x,y})=>document.elementsFromPoint(x,y).find(el=>el.matches('.react-flow__node'))?.getAttribute('data-id'),{x,y});
  await page.getByRole('button',{name:'置底',exact:true}).click();
  await expect.poll(top).toBe(await card.evaluate(el=>el.closest('.react-flow__node')!.getAttribute('data-id')));
  await page.getByRole('button',{name:'置顶',exact:true}).click();
  await expect.poll(top).toMatch(/^drawing:/);
});
