import { test, expect, type Download, type Locator, type Page } from '@playwright/test';
import type { BlockKind, ReleaseJsonManifest, RelationType } from '../../src/types/schema';

async function attribute(locator: Locator, name: string) {
  const value = await locator.getAttribute(name);
  if (!value) throw new Error(`Missing ${name}`);
  return value;
}

async function readDownload(download: Download) {
  const stream = await download.createReadStream();
  if (!stream) throw new Error('下载文件不可读');
  const decoder = new TextDecoder();
  let result = '';
  for await (const chunk of stream) result += decoder.decode(chunk, { stream: true });
  return result + decoder.decode();
}

async function downloaded(page: Page, control: Locator) {
  const [file] = await Promise.all([page.waitForEvent('download'), control.click()]);
  expect(await file.failure()).toBeNull();
  return file;
}

async function edit(field: Locator, value: string) {
  await field.fill(value);
  await field.blur();
}

const inspector = (page: Page) => page.getByTestId('workspace-inspector');

async function capture(page: Page, title: string, body: string, kind?: 'image' | 'option') {
  if (kind) {
    await page.getByTestId('sidebar-library').click();
    await page.getByTestId(`component-${kind}`).click();
  } else {
    await page.getByTestId('canvas-create-note').click();
  }
  await page.getByTestId('inline-card-title').fill(title);
  await page.getByTestId('inline-card-body').fill(body);
  await page.getByTestId('inline-card-save').click();
  return attribute(inspector(page), 'data-card-id');
}

async function attachImage(page: Page, id: string, filename: string, color: string) {
  await page.getByTestId('inspector-card-upload').evaluate(async (element, { filename, color }) => {
    const canvas = document.createElement('canvas');
    canvas.width = 160;
    canvas.height = 100;
    const context = canvas.getContext('2d')!;
    context.fillStyle = color;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = '#fffefa';
    context.fillRect(20, 25, 60, 50);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('不能生成测试图片');
    const input = element as HTMLInputElement;
    const transfer = new DataTransfer();
    transfer.items.add(new File([blob], filename, { type: 'image/png' }));
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, { filename, color });
  const image = page.getByTestId(`canvas-card-${id}`).getByRole('img', { name: filename });
  await expect(image).toHaveAttribute('src', /^data:image\/png;base64,/);
  return attribute(image, 'src');
}

async function selectCards(page: Page, ids: string[]) {
  await page.getByTestId('mode-canvas').click();
  await page.getByTestId('sidebar-outline').click();
  for (const [index, id] of ids.entries()) {
    await page.getByTestId(`layer-card-${id}`).click({ modifiers: index ? ['Shift'] : [] });
  }
}

async function connect(page: Page, from: string, to: string, type: RelationType) {
  await page.getByTestId('canvas-relation-type').selectOption(type);
  await selectCards(page, [from, to]);
  await page.keyboard.press('l');
  await expect(page.getByTestId('inspector-edge-type')).toHaveValue(type);
  return attribute(inspector(page), 'data-edge-id');
}

async function projectBlock(page: Page, ids: string[], kind: BlockKind, sectionId: string) {
  await selectCards(page, ids);
  await page.getByTestId('projection-open').click();
  await page.getByTestId('projection-kind').selectOption(kind);
  await page.getByTestId('projection-section').selectOption(sectionId);
  await page.getByTestId('projection-add').click();
  return attribute(inspector(page), 'data-block-id');
}

async function approveBody(page: Page) {
  const required = page.getByRole('group', { name: '必选正文' }).getByRole('checkbox');
  await expect(required.first()).toBeVisible();
  for (const checkbox of await required.all()) await checkbox.check();
}

test.describe('Catena Core Loop E2E', () => {
  test.use({ actionTimeout: 10_000 });
  test('boots app shell and switches between Canvas, Aurea, and Publish modes', async ({ page }) => {
    await page.goto('/#/resume');
    await expect(page.getByTestId('app-brand')).toBeVisible();
    await page.getByTestId('mode-report').click();
    await expect(page.getByLabel('Aurea 成果草稿')).toBeVisible();
    await page.getByTestId('mode-publish').click();
    await expect(page.getByRole('main', { name: '发布审批' })).toBeVisible();
  });

  for (const realCase of [false, true]) test(`${realCase ? 'Catena product case' : 'synthetic fixture'} publishes V2 offline and restores a complete private ZIP`, async ({ page, browser, baseURL }, testInfo) => {
    test.setTimeout(90_000);
    const excerptText = realCase ? '若作为表达块正文则阻断发布按钮' : '访客先找楼层编号';
    const title = realCase ? 'Catena 私人材料发布提示研究' : '入口导览研究';
    const sourceTitle = realCase ? '私人正文阻断规则' : '入口观察';
    const images = realCase ? ['reference-canvas.png', 'reference-approval.png', 'option-a.png', 'option-b.png'] :
      ['entrance-reference.png', 'lift-reference.png', 'option-a.png', 'option-b.png'];
    const originalBody = realCase ? `在预览页强制禁用勾选，${excerptText}并提示返回修改。` : `观察记录：${excerptText}，再确认目的地。`;
    const contentV1 = realCase ? '暂定在加入草稿前提示私人正文的发布影响。' : '暂定采用楼层优先的导览结构。';
    const contentV2 = realCase ? '暂定保留加入草稿前的提示，并在发布审批提供定位入口。' : '暂定采用楼层优先，并兼顾电梯抵达后的视线。';
    const note = await test.step('捕获文字、图片、方案与私人材料', async () => {
      await page.goto('/#/resume');
      await page.getByTestId('project-files-open').click();
      await page.getByTestId('project-new').click();
      await expect(page.getByTestId('project-files')).toContainText('空白本地项目已创建');
      await page.getByTestId('project-files-close').click();
      const original = await capture(page, sourceTitle, originalBody);
      await edit(page.getByTestId('inspector-card-source'), realCase ? 'docs/04_交互与视觉规范.md §2 关键异常与治理状态，第 1 项' : '授权测试素材 / 入口观察第 1 行');
      const limitation = await capture(page, '反向观察', realCase ? '当前审批已禁用私人正文勾选并阻断发布。过早增加提示可能打断只准备私有草稿的作者。' : '电梯口的访客先看可达入口标识。');
      const materials = realCase ? [
        ['现有画布参考', '空白画布提供直接捕获入口。'], ['现有发布审批参考', '私人正文在审批页被禁选。'],
        ['方案 A · 提前提示', '加入草稿前告知发布影响。'], ['方案 B · 集中处置', '在发布审批定位受阻引用。']
      ] : [
        ['入口参考图', '蓝色标识为楼层编号。'], ['电梯参考图', '图中保留电梯出口视线。'],
        ['方案 A · 楼层优先', '首屏突出楼层号。'], ['方案 B · 目的地优先', '首屏突出目的地分类。']
      ];
      const ids: string[] = [];
      const attachments: { id: string; name: string; data: string }[] = [];
      for (const [index, [label, description]] of materials.entries()) {
        const id = await capture(page, label, description, index < 2 ? 'image' : 'option');
        if (realCase) {
          await page.getByTestId('inspector-card-upload').setInputFiles('docs/user-test-materials/' + images[index]);
          await expect(page.getByTestId(`canvas-card-${id}`).getByRole('img', { name: images[index] })).toBeVisible();
        } else {
          await attachImage(page, id, images[index], ['#527363', '#a47c3d', '#4c6673', '#9b4335'][index]);
        }
        const image = page.getByTestId(`canvas-card-${id}`).getByRole('img', { name: images[index], exact: true });
        attachments.push({ id, name: images[index], data: await attribute(image, 'src') });
        ids.push(id);
      }
      const [referenceA, referenceB, optionA, optionB] = ids;
      const privateId = await capture(page, '私人观察', 'PRIVATE-TEST · 禁止公开的讨论过程');
      await page.getByTestId('card-toggle-private').click();
      const privateData = await attachImage(page, privateId, 'PRIVATE-TEST-secret.png', '#a32365');
      return { original, limitation, referenceA, referenceB, optionA, optionB, privateId, privateData, attachments };
    });

    const synthesis = await test.step('摘录原文，派生洞察并连接支持与限制', async () => {
      await selectCards(page, [note.original]);
      await page.getByTestId('canvas-surface').focus();
      await page.keyboard.press('Enter');
      const body = page.getByTestId('inline-card-body');
      await body.evaluate((element, text) => {
        const field = element as HTMLTextAreaElement;
        const start = field.value.indexOf(text);
        if (start < 0) throw new Error('摘录选段缺失');
        field.setSelectionRange(start, start + text.length);
      }, excerptText);
      await body.press('Alt+e');
      const excerpt = await attribute(inspector(page), 'data-card-id');
      await expect(page.getByTestId('inspector-card-body')).toHaveValue(excerptText);
      await page.keyboard.press('d');
      const insight = await attribute(inspector(page), 'data-card-id');
      expect(insight).not.toBe(excerpt);
      await edit(page.getByTestId('inspector-card-title'), '暂定判断');
      await edit(page.getByTestId('inspector-card-body'), '初稿判断');
      const supports = await connect(page, note.referenceA, insight, 'supports');
      const challenges = await connect(page, note.limitation, insight, 'challenges');
      return { excerpt, insight, supports, challenges };
    });

    const report = await test.step('创建三章，复用卡片并验证草稿实时更新', async () => {
      await page.getByTestId('mode-report').click();
      await edit(page.getByTestId('report-title'), title);
      const sections = page.getByTestId('report-section');
      await edit(sections.nth(0).getByTestId('report-section-title'), '问题与依据');
      await page.getByTestId('report-add-section').click();
      await edit(sections.nth(1).getByTestId('report-section-title'), '双方案比较');
      await page.getByTestId('report-add-section').click();
      await edit(sections.nth(2).getByTestId('report-section-title'), '决定与待验证');
      const [evidenceSection, compareSection, decisionSection] = await Promise.all(
        [0, 1, 2].map((index) => attribute(sections.nth(index), 'data-section-id'))
      );
      const evidence = await projectBlock(page, [synthesis.insight, synthesis.excerpt], 'evidence', evidenceSection);
      await projectBlock(page, [note.referenceA, note.referenceB], 'image', evidenceSection);
      const compare = await projectBlock(page, [note.optionA, note.optionB], 'compare', compareSection);
      await page.getByTestId('compare-choice').selectOption(note.optionA);
      await edit(inspector(page).getByRole('textbox', { name: '共同评价准则' }), realCase ? '能否在首次发布前定位受阻引用' : '首次到达时能否快速定位楼层');
      await edit(inspector(page).getByRole('textbox', { name: '决定理由' }), realCase ? '先验证能否减少返工，再观察提前提示是否打断草稿编辑。' : '先验证楼层信息的可发现性。');
      const reading = await projectBlock(page, [synthesis.insight], 'reading', decisionSection);
      await selectCards(page, [synthesis.insight]);
      await edit(page.getByTestId('inspector-card-body'), contentV1);
      await page.getByTestId('mode-report').click();
      for (const id of [evidence, reading]) await expect(page.getByTestId(`report-block-${id}`)).toContainText(contentV1);
      return { evidence, compare, reading, decisionSection };
    });

    if(realCase){
      await page.getByTestId('mode-canvas').click();
      for(const [index,name] of ['文本','箭头'].entries()){
        await page.getByText('图形与组件',{exact:true}).click();
        await page.locator('.drawing-menu').getByRole('button',{name,exact:true}).click();
        await page.getByLabel('绘图区').click({position:{x:140+index*80,y:230}});
        if(!index)await edit(page.getByLabel('文字内容'),'先确认公开范围');
      }
      await page.getByRole('button',{name:'适应画布',exact:true}).click();
      await page.screenshot({path:testInfo.outputPath('dense.png')});
      await selectCards(page,[note.original,note.privateId]);
      for(const name of ['文本','箭头'])await page.locator('.catena-left-sidebar').getByRole('button',{name,exact:true}).click({modifiers:['Shift']});
      const mix=page.getByRole('complementary',{name:'混合选区'});
      await expect(mix.getByRole('img',{name:'研究图'})).toBeVisible();
      await expect(mix).not.toContainText('PRIVATE-TEST');
      await page.screenshot({path:testInfo.outputPath('mixed.png')});
      await mix.getByTestId('projection-add').click();
      await page.getByRole('button',{name:'定位研究图来源'}).click();
      await expect(mix).toBeVisible();
    }
    const frozenV1 = await test.step('拦截私人正文，批准白名单并冻结 V1', async () => {
      const privateBlock = await projectBlock(page, [note.privateId], 'reading', report.decisionSection);
      await page.getByTestId('mode-publish').click();
      await expect(page.getByTestId(`publish-approve-${note.privateId}`)).toBeDisabled();
      await expect(page.getByTestId('publish-freeze')).toBeDisabled();
      await expect(page.frameLocator('iframe[data-testid="publish-reader-preview"]').locator('body')).not.toContainText('PRIVATE-TEST');
      await page.getByTestId('mode-report').click();
      await page.getByTestId(`report-block-${privateBlock}`).getByRole('button', { name: '选择阅读块' }).click();
      await page.getByTestId('report-remove-block').click();
      await page.getByTestId('mode-publish').click();
      await approveBody(page);
      if(realCase)for(const cb of await page.getByRole('group',{name:/研究图公开范围/}).getByRole('checkbox').all())await cb.check();
      for (const id of [note.original, note.limitation]) await page.getByTestId(`publish-approve-${id}`).check();
      await page.getByTestId('publish-freeze').click();
      await expect(page.getByTestId('publish-latest')).toContainText('已冻结 V1');
      const v1 = await readDownload(await downloaded(page, page.getByTestId('publish-download-html')));
      expect(v1).toContain(contentV1);
      expect(v1).not.toContain('PRIVATE-TEST');
      return v1;
    });

    await test.step('修订判断后冻结 V2，校验 HTML 和精选 JSON', async () => {
      if(realCase){
        await page.getByTestId('mode-canvas').click();
        await page.locator('.catena-left-sidebar').getByRole('button',{name:'文本',exact:true}).click();
        await edit(page.getByLabel('文字内容'),'先排除私人材料，再确认公开范围');
      }
      await selectCards(page, [synthesis.insight]);
      await edit(page.getByTestId('inspector-card-body'), contentV2);
      await page.getByTestId('mode-report').click();
      for (const id of [report.evidence, report.reading]) await expect(page.getByTestId(`report-block-${id}`)).toContainText(contentV2);
      await page.getByTestId('mode-publish').click();
      await approveBody(page);
      if(realCase){
        for(const cb of await page.getByRole('group',{name:/研究图公开范围/}).getByRole('checkbox').all())await cb.check();
        await page.screenshot({path:testInfo.outputPath('approval.png')});
      }
      for (const id of [note.original, note.limitation]) await page.getByTestId(`publish-approve-${id}`).check();
      await page.getByTestId('publish-freeze').click();
      await expect(page.getByTestId('publish-latest')).toContainText('已冻结 V2');
      const html = await downloaded(page, page.getByTestId('publish-download-html'));
      const published = await readDownload(html);
      const json = await downloaded(page, page.getByTestId('publish-download-json'));
      const jsonText = await readDownload(json);
      const manifest = JSON.parse(jsonText) as ReleaseJsonManifest;
      expect(manifest.version).toBe(2);
      if(realCase){
        const img=manifest.report.sections.flatMap(s=>s.blocks).find(b=>b.figureImage)?.figureImage;
        expect(img).toMatch(/^data:image\/png;base64,/);
        expect(published).toContain(img!);expect(frozenV1).not.toContain(img!);
      }
      expect(manifest.cards.find((card) => card.id === note.original)?.revision.body).toBe(originalBody);
      expect(manifest.cards.find((card) => card.id === synthesis.excerpt)?.revision.body).toBe(excerptText);
      expect(manifest.cards.find((card) => card.id === synthesis.insight)?.revision.body).toBe(contentV2);
      expect(manifest.relations).toEqual(expect.arrayContaining([
        expect.objectContaining({ id: synthesis.supports, from: note.referenceA, to: synthesis.insight, type: 'supports' }),
        expect.objectContaining({ id: synthesis.challenges, type: 'challenges' }),
        expect.objectContaining({ from: synthesis.excerpt, to: note.original, based: expect.any(String) })
      ]));
      for (const text of [published, jsonText]) {
        expect(text).not.toContain('PRIVATE-TEST');
        expect(text).not.toContain(note.privateId);
        expect(text).not.toContain(note.privateData);
      }
      const path = testInfo.outputPath('Aurea-V2.html');
      await html.saveAs(path);
      const readerContext = await browser.newContext({ offline: true });
      try {
        const reader = await readerContext.newPage();
        const networkRequests: string[] = [];
        reader.on('request', (request) => { if (/^https?:/i.test(request.url())) networkRequests.push(request.url()); });
        const prefix = path.startsWith('/') ? 'file://' : 'file:///';
        await reader.goto(prefix + path.replaceAll('\\', '/'));
        if(realCase){await reader.setViewportSize({width:390,height:844});await reader.getByRole('img',{name:'研究图',exact:true}).scrollIntoViewIfNeeded();await reader.screenshot({path:testInfo.outputPath('mobile.png')});}
        await expect(reader.getByRole('heading', { name: title })).toBeVisible();
        await expect(reader.getByText(contentV2, { exact: true })).toHaveCount(2);
        for (const name of images) {
          const image = reader.getByRole('img', { name, exact: true }).first();
          await expect(image).toBeVisible();
          expect(await image.evaluate((element) => (element as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
        }
        const provenance = reader.getByText(`来源于 · ${sourceTitle}`, { exact: true }).locator('..');
        await expect(provenance).not.toHaveAttribute('open', '');
        await provenance.locator('summary').click();
        await expect(provenance).toHaveAttribute('open', '');
        await expect(provenance.getByText(originalBody, { exact: true })).toBeVisible();
        expect(networkRequests).toEqual([]);
      } finally {
        await readerContext.close();
      }
    });

    await test.step('在干净浏览器恢复私有 ZIP 并核对历史字节', async () => {
      await page.getByTestId('project-files-open').click();
      await page.getByText('对比冻结版本').click();
      await expect(page.locator('.version-compare')).toContainText(contentV2);
      await expect(page.locator('.version-compare')).not.toContainText('PRIVATE-TEST');
      await page.getByText('对比冻结版本').click();
      const backup = await downloaded(page, page.getByTestId('backup-download'));
      const path = testInfo.outputPath('private-project.zip');
      await backup.saveAs(path);
      const recovery = await browser.newContext({ baseURL, acceptDownloads: true });
      try {
        const restored = await recovery.newPage();
        await restored.goto('/#/resume');
        await expect(restored.getByTestId(`canvas-card-${note.privateId}`)).toHaveCount(0);
        await restored.getByTestId('project-files-open').click();
        await restored.getByTestId('backup-file').setInputFiles(path);
        await restored.getByTestId('backup-restore').click();
        await expect(restored.getByTestId('project-files')).toContainText('备份已恢复为独立的本地项目');
        const restoredV1 = await downloaded(restored, restored.getByTestId('release-1-download-html'));
        expect(await readDownload(restoredV1)).toBe(frozenV1);
        await expect(restored.getByTestId('release-2-download-html')).toBeVisible();
        await restored.getByTestId('project-files-close').click();
        await expect(restored.getByTestId(`canvas-card-${note.original}`)).toContainText(originalBody);
        for (const { id, name, data } of note.attachments) {
          await expect(restored.getByTestId(`canvas-card-${id}`).getByRole('img', { name, exact: true })).toHaveAttribute('src', data);
        }
        await expect(restored.getByTestId(`canvas-card-${note.privateId}`)).toContainText('PRIVATE-TEST');
        await expect(restored.getByTestId(`canvas-card-${note.privateId}`).getByRole('img', { name: 'PRIVATE-TEST-secret.png' }))
          .toHaveAttribute('src', note.privateData);
        await restored.getByTestId('mode-report').click();
        await expect(restored.getByTestId(`report-block-${report.evidence}`)).toContainText(contentV2);
        await expect(restored.getByTestId(`report-block-${report.compare}`)).toContainText('暂定选中');
        await expect(restored.getByTestId('report-section')).toHaveCount(3);
      } finally {
        await recovery.close();
      }
    });
  });
});
