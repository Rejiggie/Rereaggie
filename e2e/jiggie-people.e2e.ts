import { readFile } from 'node:fs/promises';
import { type Page, expect, test } from '@playwright/test';
import {
  addresses,
  closeAll,
  inPlaceButTheLast,
  isLocal,
  joinPieces,
  layLast,
  lines,
  localContext,
  makeRoom,
  openHere,
  say,
  saying,
} from './jiggie-server';

test.skip(!isLocal, 'Needs a local Reaggie server: set REAGGIE_LOCAL to its origin.');

test.afterEach(({ browser }) => closeAll(browser));

const openActions = (page: Page) => page.getByRole('button', { name: 'Actions', exact: true }).click();

const openCard = async (page: Page) => {
  await page.getByTestId('points-coin').click();
  await page.locator('[data-offer="card"] button').click();
};

test('the page goes full screen from the actions and back', async ({ browser, baseURL }) => {
  const { id } = await makeRoom();
  const page = await (await localContext(browser, baseURL!)).newPage();
  const isFull = () => page.evaluate(() => !!document.fullscreenElement);

  await openHere(page, id, 'Juno');
  await openActions(page);
  await page.getByRole('button', { name: 'Full screen', exact: true }).click();
  await expect.poll(isFull).toBe(true);
  await openActions(page);
  await page.getByRole('button', { name: 'Leave full screen', exact: true }).click();
  await expect.poll(isFull).toBe(false);
  await openActions(page);
  await expect(page.getByRole('button', { name: 'Full screen', exact: true })).toBeVisible();
});

test('a scratch card is bought with points and played to its end', async ({ browser, baseURL }) => {
  test.setTimeout(120_000);

  const { id } = await makeRoom({ juke: 'yes' });
  const context = await localContext(browser, baseURL!);
  const page = await context.newPage();

  await joinPieces(id, 'Juno', 12, addresses.get(context)!);
  await openHere(page, id, 'Juno');
  await openCard(page);

  const card = page.getByTestId('jiggie-scratch');
  const status = card.getByTestId('card-status');
  const buy = card.getByTestId('card-buy');

  await expect(card.getByTestId('card-balance')).toContainText('11');
  await buy.click();
  await expect(status).toHaveText('Scratch two');
  await expect(card.getByTestId('card-balance')).toContainText('6');

  for (let field = 0; field < 3 && !(await buy.isVisible()); field++) {
    const button = card.getByTestId(`card-field-${field}`).getByRole('button');

    await button.focus();
    await page.keyboard.press('Enter');
    await expect(button).not.toHaveAccessibleName(/not scratched/);
    await page.waitForTimeout(300);
  }

  await expect(buy).toBeVisible();
  await expect(card.locator('[data-prize].font-bold')).toHaveCount(1);
});

test('a card typed in the chat opens too, and a room without a jukebox has none', async ({
  browser,
  baseURL,
}) => {
  const [withPoints, without] = [await makeRoom({ juke: 'yes' }), await makeRoom()];
  const context = await localContext(browser, baseURL!);
  const page = await context.newPage();

  await openHere(page, without.id, 'Juno');
  await expect(page.getByTestId('points-coin')).toHaveCount(0);

  await joinPieces(withPoints.id, 'Juno', 12, addresses.get(context)!);
  await openHere(page, withPoints.id, 'Juno');
  await say(page, '/card');
  await expect(page.getByTestId('jiggie-scratch').getByTestId('card-status')).toHaveText('Scratch two');
});

test('the chat offers only what jiggie.fun knows, and shows a line as it does', async ({
  browser,
  baseURL,
}) => {
  const { id } = await makeRoom();
  const context = await localContext(browser, baseURL!);

  await saying(context, [
    { type: 'chat', id: 77, name: 'Vesper', color: '#ffb900', message: 'ha :gg: :jig-chan-gg:' },
  ]);

  const page = await context.newPage();

  await openHere(page, id, 'Juno');

  const line = lines(page).getByText(':jig-chan-gg:');

  await expect(line).toBeVisible();
  await expect(lines(page).getByRole('img', { name: ':gg:' })).toHaveCount(1);

  await page.getByRole('button', { name: 'Emotes' }).click();

  const search = page.getByRole('textbox', { name: 'Search emotes' });

  await search.fill('catjam');
  await expect(page.getByTitle(':catJAM:')).toBeVisible();
  await search.fill('booba');
  await expect(page.getByTitle(':boobaShadow:')).toBeVisible();
  await search.fill('chan-salute');
  await expect(page.getByTitle(/chan-salute/)).toHaveCount(0);
});

test('the command that breaks the line is stopped, and others go through', async ({ browser, baseURL }) => {
  const { id } = await makeRoom();
  const page = await (await localContext(browser, baseURL!)).newPage();

  await openHere(page, id, 'Juno');
  await say(page, '/whispergid 1 hi');
  await expect(lines(page)).toContainText("That command doesn't work.");
  await say(page, 'still here');
  await expect(lines(page)).toContainText('still here');
});

test('the replay waits for the solve, then is offered from the menu', async ({ browser, baseURL }) => {
  test.setTimeout(120_000);

  const { id } = await makeRoom({}, inPlaceButTheLast);
  const page = await (await localContext(browser, baseURL!)).newPage();
  const menu = page.getByRole('button', { name: 'Menu', exact: true });
  const replay = page.getByRole('menuitem', { name: 'Replay' });
  const dialog = page.getByRole('dialog', { name: 'Replay' });

  await openHere(page, id, 'Juno');
  await menu.click();
  await expect(replay).toHaveAttribute('aria-disabled', 'true');
  await replay.click({ force: true });
  await expect(dialog).toHaveCount(0);
  await page.keyboard.press('Escape');

  await layLast(page);
  await expect(page.locator('rejiggie-progress')).toContainText('100%');
  await expect(page.getByTestId('end-card')).toHaveCount(1);
  await page.reload();
  await page.locator('rejiggie-roster').waitFor({ timeout: 20_000 });
  await menu.click();
  await replay.click();
  await expect(dialog.getByRole('button', { name: 'Download video' })).toBeVisible({ timeout: 20_000 });
});

test('the help says what is different in these rooms', async ({ browser, baseURL }) => {
  const { id } = await makeRoom();
  const page = await (await localContext(browser, baseURL!)).newPage();

  await openHere(page, id, 'Juno');
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Help' }).click();

  const own = page.getByTestId('jiggie-help');
  const headings = page.getByRole('dialog', { name: 'Help' }).getByRole('heading');

  await expect(own).toContainText('/help');
  await expect(own).toContainText('A spoiler.');
  await expect(own).toContainText('Click a piece');
  await expect(headings).toHaveText(['Mouse', 'Keyboard', 'Only in these rooms', 'Points', 'Jig-chan']);
});

test('all accounts go into one file, and come back out of it', async ({ browser, baseURL }) => {
  test.setTimeout(120_000);

  const page = await (await localContext(browser, baseURL!)).newPage();
  const accounts = page.getByTestId('jiggie-account');

  await page.goto('./#/account');

  for (const count of [1, 2]) {
    await page.getByRole('button', { name: 'New account' }).click();
    await expect(accounts).toHaveCount(count);
  }

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Save all accounts to a file' }).click(),
  ]);
  const buffer = await readFile(await download.path());

  expect(download.suggestedFilename()).toBe('jiggie-accounts.json');
  expect(JSON.parse(buffer.toString())).toHaveLength(2);

  const other = await (await localContext(browser, baseURL!)).newPage();
  const file = other.getByTestId('jiggie-account-file');

  await other.goto('./#/account');
  await file.setInputFiles({ name: 'a.json', mimeType: 'application/json', buffer: Buffer.from('{}') });
  await expect(other.getByText('There are no accounts in that file.')).toBeVisible();
  await file.setInputFiles({ name: 'accounts.json', mimeType: 'application/json', buffer });
  await expect(other.getByTestId('jiggie-account')).toHaveCount(2);
});
