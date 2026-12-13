import {test,expect} from '@playwright/test';

test('practice runs a real capture through a frozen release, thumbnail and tags',async({page})=>{
  await page.goto('/');await page.getByText('开始实操').click();
  await page.getByText('创建练习笔记').click();
  await page.getByTestId('inline-card-body').fill('观察记录');
  await page.getByTestId('inline-card-save').click();
  await expect(page.locator('.practice')).toContainText('2 / 3');
  await page.getByTestId('projection-open').click();await page.getByTestId('projection-add').click();
  await page.getByText('前往审批').click();
  await page.locator('[data-testid^="publish-approve-"]').first().check();
  await page.getByTestId('publish-freeze').click();
  await page.getByText('完成练习').click();
  await page.getByRole('button',{name:'返回首页'}).click();
  await expect(page.locator('.mini-map rect')).toHaveCount(1);
  await page.locator('summary').click();page.once('dialog',d=>d.accept('用户研究，学校,学校'));
  await page.getByText('编辑标签').click();await expect(page.locator('article')).toContainText('用户研究 · 学校');
  await page.reload();await page.getByLabel('搜索项目').fill('学校');await expect(page.locator('article')).toHaveCount(1);
});

test('assistant sends only confirmed text, saves private insight and blocks unreviewed publication',async({page})=>{
  let count=0;
  await page.route('https://example.org/v1/chat/completions',async route=>{
    const req=route.request();count++;
    expect(req.headers().authorization).toBe('Bearer mock-only');
    expect(req.postDataJSON().messages[1].content).toContain('公开观察');
    expect(req.postData()).not.toContain('私人探针');
    await route.fulfill({json:{choices:[{message:{content:'建议内容'}}]}});
  });
  await page.goto('/');await page.getByText('新建项目').click();
  for(const body of ['私人探针','公开观察']){
    await page.getByTestId('canvas-create-note').click();
    await page.getByTestId('inline-card-body').fill(body);
    await page.getByTestId('inline-card-save').click();
    if(body==='私人探针')await page.getByTestId('card-toggle-private').click();
  }
  await page.getByText('研究助手',{exact:true}).click();
  await page.getByText('离线提取要点').click();
  await expect(page.getByLabel(/建议草稿/)).toHaveValue('〔材料 1〕公开观察');
  await page.getByText('使用自定义 AI 接口').click();
  await page.getByLabel('完整接口地址').fill('https://example.org/v1/chat/completions');
  await page.getByLabel('模型名称').fill('mock');await page.getByLabel(/API Key/).fill('mock-only');
  expect(count).toBe(0);
  await page.getByText('确认发送').click();await page.getByText('保存为私人洞察').click();
  expect(count).toBe(1);
  await expect(page.getByTestId('card-toggle-private')).toContainText('取消私人');
  await page.getByTestId('card-toggle-private').click();
  await page.getByTestId('projection-open').click();await page.getByTestId('projection-add').click();
  await page.getByTestId('mode-publish').click();
  await expect(page.getByTestId('publish-freeze')).toBeDisabled();
  await page.getByText('回画布核对洞察').click();await page.getByText('已核对本次 AI 修订').click();
  await page.getByTestId('mode-publish').click();
  await page.locator('[data-testid^="publish-approve-"]').first().check();
  await expect(page.getByTestId('publish-freeze')).toBeEnabled();
});

test('Aurea keeps evidence local, restores settings without secrets and requires review before replacing prose',async({page})=>{
  let sent='';
  await page.route('https://example.org/v1/chat/completions',async route=>{
    sent=route.request().postData()??'';
    await route.fulfill({json:{choices:[{message:{content:'待确认说明'}}]}});
  });
  await page.goto('/#/resume');
  await page.getByTestId('mode-report').click();
  const caption=page.locator('#section-S1 .catena-report-block').filter({has:page.locator('.block-reading')}).getByLabel('草稿读者说明');
  await caption.fill('原有作者说明');await caption.blur();
  const open=()=>page.getByText('辅助撰写读者说明',{exact:true}).click();
  await open();
  const dialog=page.getByRole('dialog',{name:'研究助手'});
  await dialog.getByText(/本地证据复核/).click();
  await expect(dialog).toContainText('支持和质疑并存');
  await dialog.getByText('使用自定义 AI 接口').click();
  await dialog.getByLabel('完整接口地址').fill('https://example.org/v1/chat/completions');
  await dialog.getByLabel('模型名称').fill('test-model');
  await dialog.getByLabel(/API Key/).fill('TEST-ONLY-SECRET');
  await dialog.getByText(/管理本机配置/).click();
  await dialog.getByLabel('配置名称').fill('测试配置');
  await dialog.getByText('保存配置',{exact:true}).click();
  expect(await page.evaluate(()=>JSON.stringify(localStorage))).not.toContain('TEST-ONLY-SECRET');
  await dialog.getByText('关闭',{exact:true}).click();await open();
  await dialog.getByText('使用自定义 AI 接口').click();
  await dialog.getByText(/管理本机配置/).click();
  await dialog.getByText('测试配置',{exact:true}).click();
  await expect(dialog.getByLabel(/API Key/)).toHaveValue('');
  await expect(dialog.getByLabel('模型名称')).toHaveValue('test-model');
  await dialog.getByText('确认发送').click();
  const replace=dialog.getByText('替换读者说明',{exact:true});
  await expect(replace).toBeDisabled();
  expect(sent).not.toContain('原有作者说明');expect(sent).not.toContain('PRIVATE-TEST');
  expect(sent).not.toContain('材料 2');
  await expect(caption).toHaveValue('原有作者说明');
  await dialog.getByRole('checkbox').check();
  await dialog.getByLabel(/建议草稿/).fill('材料 99');
  await expect(dialog.getByRole('alert')).toContainText('找不到材料 99');
  await expect(replace).toBeDisabled();
  await dialog.getByLabel(/建议草稿/).fill('核对后的说明');
  await expect(replace).toBeDisabled();
  await dialog.getByRole('checkbox').check();await replace.click();
  await expect(caption).toHaveValue('核对后的说明');
  await page.getByRole('button',{name:'撤销',exact:true}).click();
  await expect(caption).toHaveValue('原有作者说明');
});
