import { expect,test,type Page } from '@playwright/test';

async function tool(page:Page,name:string) {
  await page.getByText('图形与组件',{exact:true}).click();
  await page.locator('.drawing-menu').getByRole('button',{name,exact:true}).click();
}

test('arrow endpoint follows a moved rectangle and can be detached',async({page})=>{
  await page.goto('/');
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
  const handle=(await arrow.locator('circle').last().boundingBox())!;
  await page.mouse.move(handle.x+handle.width/2,handle.y+handle.height/2);await page.mouse.down();
  await page.mouse.move(handle.x+22,handle.y+24,{steps:5});await page.mouse.up();
  const detached=await end();await moveRect();expect(await end()).toBeCloseTo(detached,0);
});

test('draw, style a master, propagate edits to instances, insert an independent template and reopen',async({page})=>{
  await page.goto('/');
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
  await page.goto('/');await tool(page,'钢笔路径');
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
