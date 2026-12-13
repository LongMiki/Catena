import {chromium} from 'playwright';
import {expect} from '@playwright/test';

await expect.poll(async()=>{try{return (await fetch('http://127.0.0.1:9223/json/version')).ok;}catch{return false;}},{timeout:15000}).toBe(true);
const browser=await chromium.connectOverCDP('http://127.0.0.1:9223',{timeout:20000});
try{
  const page=browser.contexts()[0].pages().find(p=>p.url().includes('tauri.localhost'));
  if(!page)throw Error('Desktop webview missing');
  await expect(page.getByText(/invalid\.catena/)).toBeVisible();
  await page.getByText('校验并打开',{exact:true}).click();
  await expect(page.getByRole('status')).toBeVisible();
  await page.getByRole('button',{name:'取消',exact:true}).click();
  await page.locator('[data-lesson] .home-open').click({timeout:15000});
  const card=page.getByTestId('canvas-card-lesson-observation');
  await expect(card).toBeVisible();
  await card.dblclick();
  await page.getByTestId('inline-card-body').fill('Desktop persistence check');
  await page.getByTestId('inline-card-save').click();
  await expect(page.getByText('已保存',{exact:true})).toBeVisible();
  await page.reload();
  await expect(card).toContainText('Desktop persistence check');
  await expect(page.locator('.practice')).toContainText('2 / 3');
  await page.getByLabel('缩放选项').selectOption('75');
  await expect(page.getByLabel('实际大小',{exact:true})).toHaveText('75%');
  console.log('Native WebView2 loaded local assets and restored edited card after reload');
}finally{await browser.close();}
