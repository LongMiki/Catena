import { expect,test,type Page } from '@playwright/test';

async function tool(page:Page,name:string) {
  await page.getByText('图形与组件',{exact:true}).click();
  await page.locator('.drawing-menu').getByRole('button',{name,exact:true}).click();
}

test('drawing selection aligns, changes stacking and groups without cards',async({page})=>{
  await page.goto('/#/resume');
  for(const [name,x] of [['矩形',150],['椭圆',340]] as const){
    await tool(page,name);await page.getByLabel('绘图区').click({position:{x,y:260}});
  }
  const side=page.locator('.catena-left-sidebar');
  await side.getByRole('button',{name:'矩形',exact:true}).click();
  await side.getByRole('button',{name:'椭圆',exact:true}).click({modifiers:['Shift']});
  const panel=page.getByRole('complementary',{name:'图形属性'});
  const click=(name:string)=>panel.getByRole('button',{name,exact:true}).click();
  await click('左对齐');
  const shapes=page.locator('.drawing-node');
  await expect.poll(async()=>Math.abs((await shapes.first().boundingBox())!.x-(await shapes.last().boundingBox())!.x)).toBeLessThan(1);
  await click('置顶');
  const groups=page.locator('.canvas-group');
  const count=await groups.count();
  await click('分组');await expect(groups).toHaveCount(count+1);
  await click('解除分组');await expect(groups).toHaveCount(count);
  await page.keyboard.press('Control+z');await expect(groups).toHaveCount(count+1);
});

test('mixed frame scales in one undo and duplicates both objects',async({page})=>{
  await page.goto('/#/resume');await tool(page,'矩形');
  await page.getByLabel('绘图区').click({position:{x:260,y:270}});
  await page.getByTestId('sidebar-outline').click();
  const cards=page.locator('[data-testid^="layer-card-"]');
  await cards.first().click();
  await page.locator('.catena-left-sidebar').getByRole('button',{name:'矩形',exact:true}).click({modifiers:['Shift']});
  const toggle=()=>cards.first().click({modifiers:['Shift']});
  await toggle();await expect(page.getByTestId('selection-frame')).toHaveCount(0);
  await toggle();await expect(page.getByTestId('selection-frame')).toBeVisible();
  const count=await cards.count();
  const handle=page.getByRole('button',{name:'等比缩放选区 1 1',exact:true});
  await expect(handle).toBeVisible();
  const rect=page.locator('.drawing-node svg rect');
  const width=Number(await rect.getAttribute('width'));
  await expect.poll(()=>handle.evaluate(el=>{
    const box=el.getBoundingClientRect();
    return document.elementFromPoint(box.x+box.width/2,box.y+box.height/2)===el;
  })).toBe(true);
  const b=(await handle.boundingBox())!;
  await page.mouse.move(b.x+7,b.y+7);await page.mouse.down();
  const before=(await rect.boundingBox())!.width;
  await page.mouse.move(b.x+52,b.y+52,{steps:6});
  await expect.poll(async()=>(await rect.boundingBox())!.width).toBeGreaterThan(before);
  await page.mouse.up();
  await expect.poll(async()=>Number(await rect.getAttribute('width'))).toBeGreaterThan(width);
  await page.keyboard.press('Control+z');
  await expect(rect).toHaveAttribute('width',String(width));
  await cards.first().click();
  await page.locator('.catena-left-sidebar').getByRole('button',{name:'矩形',exact:true}).click({modifiers:['Shift']});
  await page.keyboard.press('Control+d');
  await expect(rect).toHaveCount(2);await expect(cards).toHaveCount(count+1);
  await expect(page.getByText('已保存',{exact:true})).toBeVisible();await page.reload();
  await expect(rect).toHaveCount(2);
});

test('composition commits once and keeps the original text',async({page,context})=>{
  await page.goto('/#/resume');await tool(page,'文本');
  await page.getByLabel('绘图区').click({position:{x:160,y:240}});
  const editor=page.getByLabel('编辑图形文字');
  await editor.fill('原文');await editor.press('Escape');
  await page.evaluate(()=>document.activeElement?.dispatchEvent(new KeyboardEvent('keydown',{key:'Process',bubbles:true})));
  await expect(editor).toBeFocused();
  const cdp=await context.newCDPSession(page);
  await cdp.send('Input.imeSetComposition',{text:'研究',selectionStart:2,selectionEnd:2});
  await cdp.send('Input.insertText',{text:'研究'});
  await expect(editor).toHaveValue('原文研究');
  await editor.press('Escape');
  await page.getByRole('button',{name:'撤销',exact:true}).click();
  await expect(page.locator('.drawing-node foreignObject')).toHaveText('原文');
});

test('Shift during movement locks the preview and final position to the dominant axis',async({page})=>{
  await page.goto('/#/resume');await tool(page,'矩形');
  await page.getByLabel('绘图区').click({position:{x:240,y:260}});
  const shape=page.locator('.drawing-node svg rect').first();
  const b=(await shape.boundingBox())!;
  const x=b.x+b.width/2,y=b.y+b.height/2;
  await page.mouse.move(x,y);await page.mouse.down();
  await page.mouse.move(x+12,y+5);await page.keyboard.down('Shift');
  await page.mouse.move(x+70,y+30,{steps:6});
  const check=async()=>{
    await expect.poll(async()=>Math.abs((await shape.boundingBox())!.y-b.y)).toBeLessThan(1);
    expect((await shape.boundingBox())!.x).toBeGreaterThan(b.x+50);
  };
  await check();await page.mouse.up();await page.keyboard.up('Shift');await check();
});

test('rotate a rectangle then resize around its centre with the aspect locked',async({page})=>{
  await page.goto('/#/resume');await tool(page,'矩形');
  await page.getByLabel('绘图区').click({position:{x:240,y:260}});
  const inspector=page.getByRole('complementary',{name:'图形属性'});
  const value=async(label:string)=>Number(await inspector.getByLabel(label,{exact:true}).inputValue());
  const x=await value('X'),y=await value('Y'),w=await value('宽度'),h=await value('高度');
  async function drag(name:string,dx:number,dy:number,alt=false){
    const bounds=await page.getByRole('button',{name,exact:true}).boundingBox();
    if(!bounds)throw Error('missing handle: '+name);
    const px=bounds.x+bounds.width/2,py=bounds.y+bounds.height/2;
    await page.keyboard.down('Shift');if(alt)await page.keyboard.down('Alt');
    await page.mouse.move(px,py);await page.mouse.down();await page.mouse.move(px+dx,py+dy,{steps:6});await page.mouse.up();
    await page.keyboard.up('Shift');if(alt)await page.keyboard.up('Alt');
  }
  await drag('旋转图形',35,8);
  const angle=await value('旋转角度');expect(angle).not.toBe(0);expect(angle%15).toBe(0);
  await drag('缩放图形 1 1',22,20,true);
  const nw=await value('宽度'),nh=await value('高度');
  expect(nw).toBeGreaterThan(w);expect(nw/nh).toBeCloseTo(w/h);
  expect(await value('X')+nw/2).toBeCloseTo(x+w/2);expect(await value('Y')+nh/2).toBeCloseTo(y+h/2);
  await page.getByRole('button',{name:'撤销',exact:true}).click();
  await page.locator('.catena-left-sidebar').getByRole('button',{name:'矩形',exact:true}).click();
  expect(await value('宽度')).toBe(w);expect(await value('旋转角度')).toBe(angle);
});

test('new text takes focus and direct typing appends without invoking a canvas shortcut',async({page})=>{
  await page.goto('/#/resume');
  await tool(page,'文本');
  await page.getByLabel('绘图区').click({position:{x:160,y:240}});
  const editor=page.getByLabel('编辑图形文字');
  await expect(editor).toBeFocused();
  await editor.fill('原文');
  await editor.press('Escape');
  await expect(editor).toHaveCount(0);
  await page.keyboard.press('d');
  await expect(editor).toHaveValue('原文d');
  await editor.press('Escape');
  await page.keyboard.press('Enter');
  await expect(editor).toBeFocused();
  await expect(editor).toHaveValue('原文d');
});

test('arrow endpoint follows a moved rectangle and can be detached',async({page})=>{
  await page.goto('/#/resume');
  await tool(page,'矩形');
  await page.getByLabel('绘图区').click({position:{x:140,y:280}});
  const rect=page.locator('.drawing-node rect').first();
  const box=(await rect.boundingBox())!;
  const x=box.x+box.width,y=box.y+box.height/2;
  await tool(page,'箭头');
  await page.mouse.move(x+65,y+55);await page.mouse.down();await page.mouse.move(x,y);await page.mouse.up();
  const arrow=page.locator('.drawing-node').filter({has:page.locator('path')});
  const end=()=>arrow.locator('svg > g > path').last().evaluate(el=>{
    const pt=new DOMPoint(0,0).matrixTransform((el as SVGGraphicsElement).getScreenCTM()!);return pt.x;
  });
  const original=await end();
  const selectRect=()=>page.locator('.catena-left-sidebar').getByRole('button',{name:'矩形',exact:true}).click();
  const moveRect=async()=>{
    await selectRect();
    const field=page.getByRole('complementary',{name:'图形属性'}).getByRole('textbox',{name:'X',exact:true});
    await field.fill(String(Number(await field.inputValue())+50));await field.press('Tab');
  };
  await moveRect();await expect.poll(end).toBeGreaterThan(original+2);
  await page.locator('.catena-left-sidebar').getByRole('button',{name:'箭头',exact:true}).click();
  await arrow.dblclick();
  const handle=(await arrow.locator('.vector-anchor').last().boundingBox())!;
  await page.mouse.move(handle.x+handle.width/2,handle.y+handle.height/2);await page.mouse.down();
  await page.mouse.move(handle.x+22,handle.y+24,{steps:5});await page.mouse.up();
  const detached=await end();await moveRect();expect(await end()).toBeCloseTo(detached,0);
});

test('draw, style a master, propagate edits to instances, insert an independent template and reopen',async({page})=>{
  await page.goto('/#/resume');
  await tool(page,'矩形');
  const surface=page.getByLabel('绘图区');
  const b=await surface.boundingBox();
  if(!b)throw new Error('missing drawing surface');
  await page.mouse.move(b.x+50,b.y+180);await page.mouse.down();
  await page.mouse.move(b.x+180,b.y+260);await page.mouse.up();
  const inspector=page.getByRole('complementary',{name:'图形属性'});
  await inspector.getByLabel('名称',{exact:true}).fill('研究范围');
  await inspector.getByLabel('名称',{exact:true}).press('Tab');
  await inspector.getByRole('button',{name:'保存为模板'}).click();
  await inspector.getByRole('button',{name:'设为主组件'}).click();
  await inspector.getByRole('button',{name:'创建实例'}).click();
  await inspector.getByRole('button',{name:'编辑主组件'}).click();
  await inspector.getByLabel('宽度').fill('220');await inspector.getByLabel('宽度').press('Tab');
  const rects=page.locator('.drawing-node svg rect');
  await expect(rects).toHaveCount(2);
  for(const rect of await rects.all()) await expect(rect).toHaveAttribute('width','220');
  await tool(page,'模板 · 研究模板');
  await expect(rects).toHaveCount(3);
  await expect(page.getByText('已保存',{exact:true})).toBeVisible();await page.reload();
  await expect(rects).toHaveCount(3);
  await expect(rects.nth(1)).toHaveAttribute('width','220');
});

test('create a curved pen path, edit its nodes and undo',async({page})=>{
  await page.goto('/#/resume');await tool(page,'钢笔路径');
  const area=page.getByLabel('绘图区');
  await area.click({position:{x:40,y:150}});
  const b=(await area.boundingBox())!;
  await page.mouse.move(b.x+100,b.y+180);await page.mouse.down();await page.mouse.move(b.x+130,b.y+200);await page.mouse.up();
  await area.click({position:{x:195,y:150}});
  await page.getByRole('button',{name:'完成路径'}).click();
  const inspector=page.getByRole('complementary',{name:'图形属性'});
  await expect(inspector.getByRole('button',{name:'删除节点'})).toHaveCount(3);
  await inspector.getByRole('button',{name:'插入节点'}).first().click();
  await expect(inspector.getByRole('button',{name:'删除节点'})).toHaveCount(4);
  await page.getByRole('button',{name:'撤销',exact:true}).click();
  await expect(page.locator('.drawing-node svg path')).toHaveAttribute('d',/^M /);
});

test('preset zoom and Shift+2 frame drawings and mixed content',async({page})=>{
  await page.goto('/#/resume');
  await tool(page,'矩形');
  await page.getByLabel('绘图区').click({position:{x:280,y:270}});
  await page.getByTestId('sidebar-outline').click();
  const drawing=page.locator('.catena-left-sidebar').getByRole('button',{name:'矩形',exact:true});
  await drawing.click();
  const preset=page.getByLabel('缩放选项');
  await preset.selectOption('25');
  await expect(page.getByLabel('实际大小',{exact:true})).toHaveText('25%');
  await page.keyboard.press('Shift+Digit2');
  await expect(page.getByLabel('实际大小',{exact:true})).not.toHaveText('25%');
  await page.locator('[data-testid^="layer-card-"]').first().click({modifiers:['Shift']});
  await expect(page.getByTestId('selection-frame')).toBeVisible();
  await preset.selectOption('selection');
  await expect.poll(async()=>{
    const frame=await page.getByTestId('selection-frame').boundingBox();
    const view=await page.getByTestId('canvas-surface').boundingBox();
    return !!frame&&!!view&&frame.x>=view.x&&frame.y>=view.y&&frame.x+frame.width<=view.x+view.width&&frame.y+frame.height<=view.y+view.height;
  }).toBe(true);
});
