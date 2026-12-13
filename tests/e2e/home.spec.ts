import {test,expect,webkit} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

for(const engine of ['chromium','webkit'])test('Home responsive and accessible '+engine,async({browser,baseURL})=>{
  test.setTimeout(90000);
  const other=engine==='webkit'?await webkit.launch():undefined;
  try{
    for(const width of [360,430,834,1440]){
      const context=await (other??browser).newContext({baseURL,viewport:{width,height:900},hasTouch:width<1000});
      const page=await context.newPage();
      await page.goto('/');
      await expect(page.getByRole('main',{name:'Catena 首页'})).toBeVisible();
      const lesson=page.locator('[data-lesson] .home-open');
      await expect(lesson).toBeVisible();
      await page.reload();
      await expect(lesson).toHaveCount(1);
      await page.getByText('新手教程').click();
      await expect(page.getByTestId('canvas-card-lesson-observation')).toBeAttached();
      await page.getByRole('button',{name:'返回首页'}).click();
      await page.getByText('新建项目',{exact:true}).click();
      await expect(page.getByTestId('canvas-surface')).toBeVisible();
      await page.getByRole('button',{name:'返回首页'}).click();
      await expect(page.locator('.home article')).toHaveCount(2);
      expect(await page.locator('.home').evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
      const axe=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa']).analyze();
      expect(axe.violations.filter(v=>['critical','serious'].includes(v.impact??'')).map(v=>v.id)).toEqual([]);
      await page.screenshot({path:test.info().outputPath(engine+width+'.png')});
      await context.close();
    }
  }finally{await other?.close();}
});

test('Home manages projects and restores deep links',async({page})=>{
  await page.goto('/');await page.getByText('打开示例项目').click();
  await expect(page.getByTestId('canvas-surface')).toBeVisible();
  const url=page.url();
  for(const [mode,selector] of [['report','mode-report'],['publish','mode-publish'],['canvas','mode-canvas']]){
    await page.goto(url.replace(/canvas$/,mode));await page.reload();
    await expect(page.getByTestId(selector)).toHaveClass(/active/);
  }
  await page.getByRole('button',{name:'返回首页'}).click();
  const card=page.locator('.home article').first();
  await card.getByLabel('收藏').click();await page.getByText('我的收藏').click();
  await card.locator('summary').click();
  page.once('dialog',d=>d.accept('新研究'));
  await card.getByText('重命名').click();await expect(card).toContainText('新研究');
  await card.getByText('复制').click();await expect(page.locator('article')).toHaveCount(3);
  await page.getByLabel('搜索项目').fill('副本');
  await expect(page.locator('article')).toHaveCount(1);
  await card.locator('summary').click();await card.getByText('归档',{exact:true}).click();
  await expect(page.locator('article')).toHaveCount(0);
  await page.getByText('已归档').click();await card.locator('summary').click();await card.getByText('恢复').click();
  await page.getByText('最近项目',{exact:true}).first().click();await card.locator('summary').click();
  page.once('dialog',d=>d.accept());await card.getByText('删除').click();await expect(page.locator('article')).toHaveCount(0);
  await page.goto('/#/p/missing/canvas');await expect(page.getByRole('status')).toContainText('不存在');
});

test('Home migrates a v2 database to a private summary without loading project bodies on later visits',async({page})=>{
  await page.route('**/seed.html',r=>r.fulfill({contentType:'text/html',body:'<title>seed</title>'}));
  await page.goto('/seed.html');
  await page.evaluate(async()=>{
    const db=await new Promise<IDBDatabase>(resolve=>{
      const req=indexedDB.open('CatenaLocalDB',20);
      req.onupgradeneeded=()=>{
        const p=req.result.createObjectStore('projects',{keyPath:'id'});p.createIndex('updatedAt','updatedAt');
        const a=req.result.createObjectStore('assets',{keyPath:'id'});
        for(const name of ['projectId','createdAt'])a.createIndex(name,name);
        const r=req.result.createObjectStore('releases',{keyPath:['projectId','id']});
        for(const name of ['projectId','version'])r.createIndex(name,name);
        r.createIndex('[projectId+version]',['projectId','version']);
        p.add({id:'legacy',updatedAt:'2025-01-01',data:{id:'legacy',title:'旧研究',cards:[{private:true,title:'PRIVATE-TEST'}]}});
      };
      req.onsuccess=()=>resolve(req.result);
    });db.close();
  });
  await page.goto('/');await expect(page.locator('article')).toContainText('旧研究');
  await page.addInitScript(()=>{
    for(const name of ['get','getAll','openCursor'] as const){
      const proto=IDBObjectStore.prototype;
      const original=proto[name];
      Object.defineProperty(proto,name,{value:function(this:IDBObjectStore,...args:unknown[]){
        if(this.name==='projects')throw Error('Home accessed project bodies');
        return Reflect.apply(original,this,args);
      }});
    }
  });
  await page.reload();await expect(page.locator('article')).toContainText('旧研究');
  await expect(page.locator('main')).not.toContainText('PRIVATE-TEST');
});

test('删除新手项目后仅主动打开教程才会重新创建',async({page})=>{
  await page.goto('/');
  const lesson=page.locator('[data-lesson]');
  await lesson.locator('summary').click();
  page.once('dialog',d=>d.accept());
  await lesson.getByText('删除').click();
  await expect(lesson).toHaveCount(0);
  await page.reload();
  await expect(page.getByText(/从空白项目开始/)).toBeVisible();
  await expect(lesson).toHaveCount(0);
  await page.getByText('新手教程').click();
  await expect(page.getByTestId('canvas-card-lesson-observation')).toBeVisible();
});
