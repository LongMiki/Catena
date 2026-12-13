import {test,expect} from '@playwright/test';

test('copy a card between local projects and undo without changing the source',async({page})=>{
  await page.goto('/');
  await page.locator('[data-lesson] .home-open').click();
  await page.getByTestId('canvas-card-lesson-observation').click();
  const surface=page.getByTestId('canvas-surface');
  await surface.focus();
  const token=await page.evaluate(()=>{
    const data=new DataTransfer();
    document.activeElement!.dispatchEvent(new ClipboardEvent('copy',{clipboardData:data,bubbles:true,cancelable:true}));
    return data.getData('application/x-catena-selection');
  });
  expect(token).toMatch(/^[a-f0-9-]{36}$/);
  await page.getByRole('button',{name:'返回首页'}).click();
  await page.getByText('新建项目',{exact:true}).click();
  await surface.focus();
  await page.evaluate(value=>{
    const data=new DataTransfer();
    data.setData('application/x-catena-selection',value);
    document.activeElement!.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
  },token);
  const card=page.getByRole('article',{name:'窗边座位'});
  await expect(card).toContainText('六个空位');
  await page.keyboard.press('Control+z');
  await expect(card).toHaveCount(0);
  await page.getByRole('button',{name:'返回首页'}).click();
  await page.locator('[data-lesson] .home-open').click();
  await expect(card).toContainText('六个空位');
});

test('workbench theme survives reload without modifying project colors',async({page})=>{
  await page.goto('/');
  await page.getByText('切换工作台明暗').click();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-chrome','night');
  await page.locator('[data-lesson] .home-open').click();
  await expect(page.getByTestId('canvas-surface')).toHaveAttribute('data-tone','light');
  await page.screenshot({path:test.info().outputPath('night.png')});
});

test('drag a drawing into the card stack and undo the layer order',async({page})=>{
  await page.goto('/#/resume');
  await page.getByText('图形与组件',{exact:true}).click();
  await page.locator('.drawing-menu').getByRole('button',{name:'矩形',exact:true}).click();
  await page.getByLabel('绘图区').click({position:{x:250,y:230}});
  await page.getByTestId('sidebar-outline').click();
  const rows=page.locator('[data-testid^="layer-card-"],[data-testid^="layer-drawing-"]');
  const order=()=>rows.evaluateAll(elements=>elements.map(el=>el.getAttribute('data-testid')));
  const drawing=page.locator('[data-testid^="layer-drawing-"]').first();
  await expect(drawing).toBeVisible();
  const before=await order();
  const name=await drawing.getAttribute('data-testid');
  const target=page.getByTestId('layer-card-C01');
  await drawing.dragTo(target);
  await expect.poll(async()=>{const list=await order();return list.indexOf(name)+1===list.indexOf('layer-card-C01')}).toBe(true);
  await page.keyboard.press('Control+z');
  await expect.poll(order).toEqual(before);
});

test('edge auto-pan keeps pointer and card together at release',async({page})=>{
  await page.goto('/#/resume');
  const card=page.getByTestId('canvas-card-C01');
  await expect(card).toBeVisible();
  const view=(await page.getByTestId('canvas-surface').boundingBox())!;
  const start=(await card.boundingBox())!;
  const x=view.x+view.width-6,y=view.y+view.height/2;
  const transform=()=>page.locator('.react-flow__viewport').evaluate(el=>el.style.transform);
  const initial=await transform();
  await page.mouse.move(start.x+start.width/2,start.y+start.height/2);
  await page.mouse.down();
  await page.mouse.move(x,y,{steps:12});
  await expect.poll(transform).not.toBe(initial);
  await page.mouse.up();
  await expect.poll(async()=>{const b=(await card.boundingBox())!;return Math.abs(b.x+b.width/2-x)}).toBeLessThan(16);
});

test('nested groups persist, select at either level and ungroup one level at a time',async({page})=>{
  await page.goto('/');
  await page.locator('[data-lesson] .home-open').click();
  const layers=page.locator('[data-testid^="layer-card-"]');
  await layers.nth(0).click();
  await layers.nth(1).click({modifiers:['Shift']});
  await page.keyboard.press('Control+g');
  const groups=page.locator('.layer-branch');
  await expect(groups).toHaveCount(1);
  await layers.nth(2).click({modifiers:['Shift']});
  await page.keyboard.press('Control+g');
  await expect(groups).toHaveCount(2);
  await expect(page.getByText('已保存',{exact:true})).toBeVisible();
  await page.reload();
  await expect(groups).toHaveCount(2);
  await groups.last().getByText('选组').click();
  await expect(page.locator('[data-testid^="layer-card-"][aria-pressed=true]')).toHaveCount(2);
  await groups.first().getByText('选组').click();
  await expect(page.locator('[data-testid^="layer-card-"][aria-pressed=true]')).toHaveCount(3);
  await page.keyboard.press('Control+Shift+g');
  await expect(groups).toHaveCount(1);
  await page.keyboard.press('Control+z');
  await expect(groups).toHaveCount(2);
});

test('cross-tab paste uses an opaque token and reads a saved selection',async({page,context})=>{
  await page.goto('/');
  await page.locator('[data-lesson] .home-open').click();
  await page.getByTestId('canvas-card-lesson-observation').click();
  await page.getByTestId('canvas-surface').focus();
  const token=await page.evaluate(()=>{
    const data=new DataTransfer();
    document.activeElement!.dispatchEvent(new ClipboardEvent('copy',{clipboardData:data,bubbles:true,cancelable:true}));
    return data.getData('application/x-catena-selection');
  });
  expect(token).toMatch(/^[a-f0-9-]{36}$/);
  const other=await context.newPage();
  await other.goto('/');
  await other.getByText('新建项目',{exact:true}).click();
  await other.getByTestId('canvas-surface').focus();
  await other.evaluate(value=>{
    const data=new DataTransfer();
    data.setData('application/x-catena-selection',value);
    document.activeElement!.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
  },token);
  await expect(other.getByRole('article',{name:'窗边座位'})).toContainText('六个空位');
  await expect(other.getByRole('article')).toHaveCount(1);
  await other.close();
});
