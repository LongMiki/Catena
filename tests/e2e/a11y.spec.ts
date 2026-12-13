import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

async function serious(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  const list = results.violations
    .filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
    .map((violation) => ({
      id: violation.id,
      impact: violation.impact,
      help: violation.help,
      nodes: violation.nodes.slice(0, 6).map((node) => node.target.join(' '))
    }));
  if (list.length) console.log(JSON.stringify(list, null, 2));
  return list;
}

test('the canvas has no serious accessibility violations', async ({ page }) => {
  await page.goto('/#/resume');
  await page.waitForSelector('[data-testid="canvas-surface"]');
  expect(await serious(page)).toEqual([]);
});

test('the Aurea paper has no serious accessibility violations', async ({ page }) => {
  await page.goto('/#/resume');
  await page.getByRole('button', { name: 'Aurea 成果', exact: true }).click();
  await page.waitForTimeout(300);
  expect(await serious(page)).toEqual([]);
});

test('the publish checklist has no serious accessibility violations', async ({ page }) => {
  await page.goto('/#/resume');
  await page.getByRole('button', { name: '预览与发布', exact: true }).click();
  await page.waitForTimeout(400);
  expect(await serious(page)).toEqual([]);
});
