import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { expect } from '@playwright/test';

if (!process.argv[2]) throw new Error('Usage: npm run test:pages -- https://owner.github.io/repository/');
const site = new URL(process.argv[2]);
assert(site.protocol === 'https:' || (site.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(site.hostname)),
  'Pages smoke test requires HTTPS or a local secure context.');
assert(!site.search && !site.hash, 'Provide the Pages deployment URL without a query or fragment.');
if (!site.pathname.endsWith('/')) site.pathname += '/';

const browser = await chromium.launch({ executablePath: process.env.CATENA_CHROMIUM_EXECUTABLE });
try {
  const context = await browser.newContext();
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  // The endpoint may take a short time to start serving a new deployment.
  await expect.poll(async () => {
    try {
      const response = await page.goto(site.href, { waitUntil: 'domcontentloaded', timeout: 15_000 });
      return response?.status();
    } catch {
      return 0;
    }
  }, { timeout: 90_000, intervals: [1000, 3000, 5000, 10000] }).toBe(200);
  assert.equal(page.url().split('#')[0], site.href);
  await page.getByRole('button',{name:'新建项目',exact:true}).click();
  await expect(page.getByTestId('canvas-surface')).toBeVisible();
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));

  const installed = await page.evaluate(async () => {
    const manifestUrl = document.querySelector('link[rel="manifest"]').href;
    const response = await fetch(manifestUrl);
    if (!response.ok) throw new Error(`Manifest responded with ${response.status}`);
    const manifest = await response.json();
    const icons = await Promise.all(manifest.icons.map(async (icon) => {
      const image = new Image();
      image.src = new URL(icon.src, manifestUrl).href;
      await image.decode();
      return [image.src, image.naturalWidth, image.naturalHeight];
    }));
    const registration = await navigator.serviceWorker.ready;
    return {
      manifestUrl, start: new URL(manifest.start_url, manifestUrl).href,
      scope: new URL(manifest.scope, manifestUrl).href, workerScope: registration.scope,
      workerScript: navigator.serviceWorker.controller.scriptURL, icons
    };
  });
  assert.equal(installed.manifestUrl, new URL('manifest.webmanifest', site).href);
  assert.equal(installed.start, site.href);
  assert.equal(installed.scope, site.href);
  assert.equal(installed.workerScope, site.href);
  assert.equal(installed.workerScript, new URL('sw.js', site).href);
  assert.deepEqual(installed.icons, [
    [new URL('icons/catena-192.png', site).href, 192, 192],
    [new URL('icons/catena-512.png', site).href, 512, 512],
    [new URL('icons/catena-maskable-512.png', site).href, 512, 512]
  ]);

  const title = `Pages 离线验收 ${randomUUID()}`;
  const body = '浏览器本地保存验证';
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId('canvas-surface')).toBeVisible();
  await page.getByTestId('canvas-create-note').click();
  await page.getByTestId('inline-card-title').fill(title);
  await page.getByTestId('inline-card-body').fill(body);
  await page.getByTestId('inline-card-save').click();
  await expect(page.getByText('已保存', { exact: true })).toBeVisible();
  const deepLink = page.url();
  await page.close();

  const reopened = await context.newPage();
  reopened.on('pageerror', (error) => errors.push(error.message));
  await reopened.goto(deepLink);
  await expect(reopened.getByRole('article', { name: title })).toContainText(body);
  await reopened.getByTestId('mode-report').click();
  await expect(reopened.getByLabel('Aurea 成果草稿')).toBeVisible();
  await reopened.getByTestId('mode-publish').click();
  await expect(reopened.getByRole('main', { name: '发布审批' })).toBeVisible();
  assert.deepEqual(errors, []);
  console.log(`Verified ${site.href}: manifest, scoped worker, offline start, local persistence and lazy views.`);
} finally {
  await browser.close();
}
