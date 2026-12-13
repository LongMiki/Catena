import { expect, test } from '@playwright/test';

test('exports a paginated PDF directly from the publish preview', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#/resume');
  await page.getByTestId('mode-publish').click();
  await page.getByTestId('publish-reader-preview').waitFor();

  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 60_000 }),
    page.getByTestId('publish-preview-pdf').click()
  ]);
  expect(download.suggestedFilename()).toMatch(/\.pdf$/);

  const stream = await download.createReadStream();
  if (!stream) throw new Error('PDF 下载不可读');
  const chunks: Uint8Array[] = [];
  for await (const chunk of stream) chunks.push(new Uint8Array(chunk));
  const bytes = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.length, 0));
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }

  const text = new TextDecoder('latin1').decode(bytes);
  expect(text.startsWith('%PDF-1.4')).toBe(true);
  const pages = text.match(/\/Type \/Page\b/g)?.length ?? 0;
  expect(pages).toBeGreaterThanOrEqual(2);
  expect(text).toContain('%%EOF');
});
