import { test, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';

const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

async function htmlDownload(page, button) {
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId(button).click()]);
  return readFile(await download.path());
}

test('production PWA upgrades in place and preserves the project, image and original V1 bytes', async ({ page, context }, info) => {
  test.setTimeout(120_000);
  const bench = info.outputPath('deployments');
  await mkdir(bench, { recursive: true });
  // Keep esbuild's temporary files in the workspace on Windows.
  process.env.TMP = process.env.TEMP = bench;
  const next = process.env.CATENA_NEW_DIST || resolve(bench, 'next');
  if (!process.env.CATENA_NEW_DIST) {
    const { build } = await import('vite');
    await build({ logLevel: 'warn', build: { outDir: next } });
  }
  const old = process.env.CATENA_OLD_DIST || resolve(bench, 'legacy');
  if (!process.env.CATENA_OLD_DIST) {
    await cp(next, old, { recursive: true });
    const manifest = (await readFile(resolve(next, 'sw.js'), 'utf8')).match(/^const PRECACHE = (.+);$/m)?.[1];
    expect(manifest).toBeTruthy();
    const legacy = await readFile('tests/fixtures/legacy-service-worker.js', 'utf8');
    await writeFile(resolve(old, 'sw.js'), legacy.replace('__CACHE_VERSION__', 'legacy-pwa-fixture')
      .replace('/*__PRECACHE__*/ []', manifest));
  }
  const following = resolve(bench, 'following');
  await cp(next, following, { recursive: true });
  const indexPath = resolve(following, 'index.html');
  await writeFile(indexPath, (await readFile(indexPath, 'utf8')).replace('</head>', '<meta name="release-probe" content="following"></head>'));
  const workerPath = resolve(following, 'sw.js');
  await writeFile(workerPath, (await readFile(workerPath, 'utf8')).replace(/^const VERSION = .+;$/m, "const VERSION = 'following-fixture';"));

  let deployed = resolve(old);
  const server = createServer(async (request, response) => {
    const path = new URL(request.url, 'http://localhost').pathname;
    if (path === '/') return response.writeHead(200, { 'Content-Type': 'text/html' }).end('<title>Upgrade probe</title>');
    if (!path.startsWith('/catena/')) return response.writeHead(404).end();
    const file = resolve(deployed, path.slice('/catena/'.length) || 'index.html');
    if (!file.startsWith(deployed + sep)) return response.writeHead(404).end();
    try {
      const data = await readFile(file);
      response.writeHead(200, { 'Content-Type': mime[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
      response.end(data);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const url = `http://127.0.0.1:${server.address().port}/catena/`;
  async function upgrade(directory, whileWaiting) {
    deployed = resolve(directory);
    await page.evaluate(async () => (await navigator.serviceWorker.ready).update());
    await page.waitForFunction(async () => Boolean((await navigator.serviceWorker.getRegistration())?.waiting));
    if (whileWaiting) await whileWaiting();
    await page.goto('about:blank');
    const probe = await context.newPage();
    // An uncontrolled page keeps the origin available while the old app client is gone.
    try {
      await probe.goto(url.replace('/catena/', '/'));
      await probe.waitForFunction(async (scope) => {
        const registration = await navigator.serviceWorker.getRegistration(scope);
        return registration?.active?.state === 'activated' && !registration.waiting && !registration.installing;
      }, url);
    } finally {
      await probe.close();
    }
  }

  try {
    await page.goto(url+'#/resume');
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
    await page.getByTestId('project-files-open').click();
    await page.getByTestId('project-new').click();
    await expect(page.getByTestId('project-files')).toContainText('空白本地项目已创建');
    await page.getByTestId('project-files-close').click();
    await page.getByTestId('canvas-create-note').click();
    await page.getByTestId('inline-card-title').fill('跨版本项目素材');
    await page.getByTestId('inline-card-body').fill('旧构建保存的原文');
    await page.getByTestId('inline-card-save').click();
    const id = await page.getByTestId('workspace-inspector').getAttribute('data-card-id');
    await page.getByTestId('inspector-card-upload').setInputFiles('docs/user-test-materials/reference-canvas.png');
    const card = page.getByTestId(`canvas-card-${id}`);
    const image = card.getByRole('img', { name: 'reference-canvas.png' });
    await expect(image).toHaveAttribute('src', /^data:image\/png;base64,/);
    const imageBytes = await image.getAttribute('src');
    await page.getByTestId('projection-open').click();
    await page.getByTestId('projection-add').click();
    await page.getByTestId('mode-publish').click();
    await page.getByTestId(`publish-approve-${id}`).check();
    await page.getByTestId('publish-freeze').click();
    await expect(page.getByTestId('publish-latest')).toContainText('已冻结 V1');
    const before = await htmlDownload(page, 'publish-download-html');

    await upgrade(next);
    await context.setOffline(true);
    await page.goto(url+'#/resume');
    await expect(card).toContainText('旧构建保存的原文');
    await expect(image).toHaveAttribute('src', imageBytes);
    await page.getByTestId('mode-report').click();
    await expect(page.getByLabel('Aurea 成果草稿')).toContainText('旧构建保存的原文');
    await page.getByTestId('project-files-open').click();
    expect(await htmlDownload(page, 'release-1-download-html')).toEqual(before);
    await page.getByTestId('project-files-close').click();
    await page.getByTestId('mode-canvas').click();
    await context.setOffline(false);

    const otherClient = await context.newPage();
    await otherClient.goto(url+'#/resume');
    try {
      await upgrade(following, async () => {
        await page.reload();
        await expect(page.getByTestId('canvas-surface')).toBeVisible();
        await expect(page.locator('meta[name="release-probe"]')).toHaveCount(0);
        await otherClient.close();
      });
    } finally {
      if (!otherClient.isClosed()) await otherClient.close();
    }
    await context.setOffline(true);
    await page.goto(url+'#/resume');
    await expect(page.locator('meta[name="release-probe"]')).toHaveAttribute('content', 'following');
    await expect(image).toHaveAttribute('src', imageBytes);
  } finally {
    await context.setOffline(false);
    await page.goto('about:blank');
    await new Promise((done) => { server.close(done); server.closeAllConnections(); });
  }
});
