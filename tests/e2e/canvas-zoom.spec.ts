import { expect, test } from '@playwright/test';

test('ctrl+wheel zooms the canvas and plain wheel does not', async ({ page }) => {
  await page.goto('/#/resume');
  const zoom = page.locator('.canvas-toolbar button[aria-label="实际大小"]');
  const before = await zoom.innerText();
  await page.mouse.move(520, 420);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -220);
  await page.keyboard.up('Control');
  await expect.poll(async () => zoom.innerText()).not.toBe(before);
  const afterCtrl = await zoom.innerText();
  await page.mouse.wheel(0, -120);
  await expect.poll(async () => zoom.innerText()).toBe(afterCtrl);
});
