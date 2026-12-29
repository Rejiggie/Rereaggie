import { expect, Page, test } from '@playwright/test';
import { closeAll, isLocal, localContext, makeRoom, openHere } from './jiggie-server';

test.skip(!isLocal, 'Needs a local Reaggie server: set REAGGIE_LOCAL to its origin.');

test.afterEach(({ browser }) => closeAll(browser));

const card = (page: Page) => page.getByTestId('tour');

test('somebody new gets the tour in a room, up to moving the panels', async ({ browser, baseURL }) => {
  test.setTimeout(120_000);

  const { id } = await makeRoom({ juke: 'yes' });
  const context = await localContext(browser, baseURL!, undefined, true);
  const page = await context.newPage();

  await openHere(page, id, 'Juno');
  await expect(card(page)).toBeVisible({ timeout: 20_000 });

  const said: string[] = [];

  for (let step = 0; step < 12; step++) {
    said.push(await card(page).innerText());
    if (said.at(-1)!.includes('choose User settings')) break;

    await card(page).getByRole('button', { name: 'Next' }).click();
    await expect.poll(() => card(page).innerText()).not.toBe(said.at(-1));
  }

  expect(said.at(-1)).toContain('choose User settings');

  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('menuitem', { name: 'User settings' }).click();
  await expect(card(page)).toContainText('Arrange panels is in here');
  await page.getByRole('button', { name: 'Arrange panels' }).click();
  await expect(card(page)).toContainText('Drag a panel');

  const chat = page.locator('rejiggie-panel[panel="chat"]');
  await expect(chat.getByRole('group', { name: 'Chat' })).toBeVisible();
  await expect(page.locator('.p-overlay-mask')).toHaveCount(0);

  const from = (await chat.boundingBox())!;

  await page.mouse.move(from.x + from.width / 2, from.y + 20);
  await page.mouse.down();
  await page.mouse.move(from.x - 200, from.y - 100, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await chat.boundingBox())!.x).toBeLessThan(from.x);

  const toolbar = page.getByRole('toolbar', { name: 'Arrange panels' });

  await toolbar.getByRole('button', { name: 'Done' }).click();
  await expect(toolbar).toHaveCount(0);
  await expect(card(page)).toHaveCount(0);

  await page.reload();
  await page.locator('rejiggie-roster').waitFor();
  await page.waitForTimeout(6_000);
  await expect(card(page)).toHaveCount(0);
});

test("a language chosen in the tour of a room is the whole page's when the tour ends", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(120_000);

  const { id } = await makeRoom();
  const context = await localContext(browser, baseURL!, undefined, true);
  const page = await context.newPage();

  await openHere(page, id, 'Juno');
  await expect(card(page)).toBeVisible({ timeout: 20_000 });
  await card(page).getByRole('combobox').click();
  await page.getByRole('option', { name: 'Nederlands' }).click();
  await expect(card(page).getByRole('button', { name: 'Volgende' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en-US');

  await page.keyboard.press('Escape');
  await expect(page.locator('html')).toHaveAttribute('lang', 'nl');
  await expect(page.locator('rejiggie-roster')).toBeVisible();
  await page.waitForTimeout(4_000);
  await expect(card(page)).toHaveCount(0);
});

test('somebody new gets the tour of the studio at the first visit, before there is a picture', async ({
  browser,
  baseURL,
}) => {
  const context = await localContext(browser, baseURL!, undefined, true);
  const page = await context.newPage();

  await page.goto('./#/#new');
  await page.getByRole('button', { name: 'Open the board studio' }).click();
  await expect(card(page)).toContainText('for that puzzle only', { timeout: 20_000 });
});
