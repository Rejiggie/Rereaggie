import { expect, Page, test } from '@playwright/test';
import { closeAll, isLocal, localContext, makeRoom, openHere } from './jiggie-server';

test.skip(!isLocal, 'Needs a local Reaggie server: set REAGGIE_LOCAL to its origin.');

test.afterEach(({ browser }) => closeAll(browser));

const welcome = (page: Page) => page.getByRole('dialog', { name: 'Welcome to Re:reaggie' });

const feedback = /#\/rereaggie-feedback$/;

const close = (page: Page) => welcome(page).getByRole('button', { name: 'Close' }).click();

test('somebody new is welcomed once, and again from under the overview', async ({ browser, baseURL }) => {
  const context = await localContext(browser, baseURL!, undefined, false, true);
  const page = await context.newPage();
  const again = page.getByRole('button', { name: "What's different" });

  await page.goto('./');
  await expect(welcome(page)).toContainText('only the page you play on is new.');
  await expect(welcome(page).getByRole('listitem')).toHaveCount(8);
  await expect(welcome(page).getByTestId('welcome-account')).toContainText('Export All Setups');
  await expect(welcome(page).getByRole('link', { name: 'Account page' })).toHaveAttribute(
    'href',
    /#\/account$/,
  );
  await expect(welcome(page).getByRole('link', { name: 'Feedback room' })).toHaveAttribute('href', feedback);
  await close(page);
  await expect(welcome(page)).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Feedback room', exact: true })).toHaveAttribute(
    'href',
    feedback,
  );

  await page.reload();
  await expect(again).toBeVisible();
  await page.waitForTimeout(1_000);
  await expect(welcome(page)).toHaveCount(0);
  await again.click();
  await expect(welcome(page)).toBeVisible();
  await close(page);
  await expect(welcome(page)).toHaveCount(0);
});

test('the welcome comes back in the language chosen in it, which stays', async ({ browser, baseURL }) => {
  const context = await localContext(browser, baseURL!, undefined, false, true);
  const page = await context.newPage();
  const inDutch = page.getByRole('dialog', { name: 'Welkom bij Re:reaggie' });

  await page.goto('./');
  await welcome(page).getByRole('combobox', { name: 'Language' }).click();
  await page.getByRole('option', { name: 'Nederlands' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'nl');
  await expect(inDutch).toBeVisible();
  await inDutch.getByRole('button', { name: 'Sluiten' }).click();
  await expect(inDutch).toHaveCount(0);

  await page.reload();
  await expect(page.getByRole('link', { name: 'Feedbackruimte', exact: true })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'nl');
  await page.waitForTimeout(1_000);
  await expect(inDutch).toHaveCount(0);
});

test('a first visit that begins in a room is welcomed there, and the tour waits', async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(120_000);

  const { id } = await makeRoom();
  const context = await localContext(browser, baseURL!, undefined, true, true);
  const page = await context.newPage();
  const tour = page.getByTestId('tour');

  await openHere(page, id, 'Juno');
  await expect(welcome(page)).toBeVisible();
  await page.waitForTimeout(4_000);
  await expect(tour).toHaveCount(0);
  await close(page);
  await expect(tour).toBeVisible({ timeout: 20_000 });
});
