/**
 * Generates the brand raster assets from the HTML/SVG sources in docs/brand.
 * Run after changing the seal, palette or lockup:
 *   node scripts/build-brand.mjs
 */
import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

const root = process.cwd().replaceAll('\\', '/');
const browser = await chromium.launch({ executablePath: process.env.CATENA_CHROMIUM_EXECUTABLE || undefined });
const page = await browser.newPage();
await mkdir('brand', { recursive: true });

const fileUrl = (name, query = '') => `file:///${root}/docs/brand/${name}${query}`;

async function icon(size, variant, file) {
  await page.setViewportSize({ width: size, height: size });
  await page.goto(fileUrl('icon.html', `?s=${size}&v=${variant}`));
  await page.waitForTimeout(200);
  await page.locator('.icon').screenshot({ path: file });
  console.log('wrote', file);
}

await icon(512, 'app', 'public/icons/catena-512.png');
await icon(512, 'app', 'brand/icon-512.png');
await icon(192, 'app', 'public/icons/catena-192.png');
await icon(192, 'app', 'brand/icon-192.png');
await icon(180, 'app', 'brand/apple-touch-icon.png');
await icon(32, 'flat', 'brand/favicon-32.png');
await icon(512, 'maskable', 'public/icons/catena-maskable-512.png');
await icon(512, 'maskable', 'brand/icon-maskable-512.png');

await page.setViewportSize({ width: 1200, height: 630 });
await page.goto(fileUrl('og.html'));
await page.waitForTimeout(250);
await page.locator('.og').screenshot({ path: 'brand/og-image.png' });
console.log('wrote brand/og-image.png');

await page.setViewportSize({ width: 1600, height: 500 });
await page.goto(fileUrl('banner.html'));
await page.waitForTimeout(250);
await page.locator('.banner').screenshot({ path: 'brand/readme-banner.png' });
console.log('wrote brand/readme-banner.png');

await browser.close();
