import { expect, test } from '@playwright/test';
import { newContext } from '../tools/shared/context';

test('the page is there', async ({ browser }) => {
  const context = await newContext(browser);
  const page = await context.newPage();

  await page.goto('./');
  await expect(page.getByRole('heading', { name: 'Re:reaggie' })).toBeVisible();
  await context.close();
});
