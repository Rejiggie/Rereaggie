import { expect, test } from '@playwright/test';
import {
  closeAll,
  drawAnswer,
  isLocal,
  lines,
  localContext,
  makeRoom,
  openHere,
  openThere,
  reaggie,
  saying,
  writePoll,
} from './jiggie-server';

test.skip(!isLocal, 'Needs a local Reaggie server: set REAGGIE_LOCAL to its origin.');

test.afterEach(({ browser }) => closeAll(browser));

test('a message of several lines is one message on both pages', async ({ browser, baseURL }) => {
  test.setTimeout(120_000);

  const { id } = await makeRoom();
  const [ours, theirs] = await Promise.all(
    [1, 2].map(async () => (await localContext(browser, baseURL!)).newPage()),
  );

  await openHere(ours, id, 'Juno');
  await openThere(theirs, id, 'Vesper');

  const field = ours.getByRole('textbox', { name: 'Message', exact: true });

  await field.click();
  await ours.keyboard.type('first line');
  await ours.keyboard.press('Shift+Enter');
  await ours.keyboard.type('second line');
  await expect(field).toHaveValue('first line\nsecond line');
  await ours.keyboard.press('Enter');
  await expect(field).toHaveValue('');
  await expect(lines(ours).getByText('second line')).toBeVisible();
  await expect(theirs.getByText('second line')).toBeVisible({ timeout: 20_000 });
});

test('the host draws an area for each answer of a poll', async ({ browser, baseURL }) => {
  const { id, secret } = await makeRoom();
  const page = await (await localContext(browser, baseURL!)).newPage();
  const guest = await (await localContext(browser, baseURL!)).newPage();
  const things = page.getByTestId('board-thing');
  const hint = page.locator('rejiggie-area-draw').getByRole('status');
  const drawn = page.locator('rejiggie-area-draw div.border-dashed');
  const dialog = page.getByRole('dialog', { name: 'New poll' });
  const [yes, no] = [450, 700].map(x => ({ x, y: 250, width: 150, height: 150 }));

  await openHere(page, id, 'Juno', secret);
  await openHere(guest, id, 'Vesper');
  await writePoll(page, 'Tea?', ['yes', 'no']);
  await expect(hint).toContainText('"yes" (1 of 2)');

  await page.mouse.move(yes.x, yes.y);
  await page.mouse.down();
  await page.mouse.move(yes.x + 150, yes.y + 150, { steps: 6 });
  await expect(drawn).toHaveText('yes');
  await page.mouse.up();
  await expect(hint).toContainText('"no" (2 of 2)');
  await expect(things).toHaveText(['yes']);

  await page.mouse.click(800, 500);
  await expect(hint).toContainText('"no" (2 of 2)');

  await page.keyboard.press('Escape');
  await expect(hint).toContainText('"yes" (1 of 2)');
  await expect(things).toHaveCount(0);

  await drawAnswer(page, yes);
  await hint.getByRole('button', { name: 'Back' }).click();
  await expect(hint).toContainText('"yes" (1 of 2)');
  await hint.getByRole('button', { name: 'Back' }).click();
  await expect(dialog.getByRole('textbox', { name: 'Question' })).toHaveValue('Tea?');

  await dialog.getByRole('button', { name: 'Draw the areas' }).click();
  await drawAnswer(page, yes);
  await drawAnswer(page, no);
  await expect(page.getByTestId('poll-question')).toContainText('Tea?');
  await expect(things).toHaveCount(2);
  await expect(guest.getByTestId('board-thing')).toHaveCount(2);

  const [first, second] = [(await things.nth(0).boundingBox())!, (await things.nth(1).boundingBox())!];

  expect(Math.abs(first.x - yes.x)).toBeLessThan(4);
  expect(Math.abs(second.x + second.width - no.x - no.width)).toBeLessThan(4);

  await page.getByRole('button', { name: 'Actions', exact: true }).click();
  await expect(page.getByRole('button', { name: 'New poll', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Close poll', exact: true }).click();
  await expect(things).toHaveCount(0);

  await guest.getByRole('button', { name: 'Actions', exact: true }).click();
  await expect(guest.getByRole('button', { name: 'Add an area' })).toBeVisible();
  await expect(guest.getByRole('button', { name: 'New poll', exact: true })).toHaveCount(0);
});

test('a player with an account has its mark', async ({ browser, baseURL }) => {
  const { id } = await makeRoom();
  const known = await localContext(browser, baseURL!);
  const token = `e2e-${Date.now()}`;

  await fetch(`${reaggie}/api/token/${token}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Vesper' }),
  });
  await known.addInitScript(code => localStorage.setItem('rejiggie-reaggie-token', code), token);
  await openHere(await known.newPage(), id, 'Vesper');

  const page = await (await localContext(browser, baseURL!)).newPage();

  await openHere(page, id, 'Juno');
  await expect(page.locator('rejiggie-roster').getByTitle('Has an account')).toHaveCount(1);
});

test('a pasted link says what song it is before it is paid for', async ({ browser, baseURL }) => {
  const { id } = await makeRoom({ juke: 'yes' });
  const context = await localContext(browser, baseURL!);
  let seconds = 200;

  await saying(context, [{ type: 'points', qty: 40 }]);
  await context.route('**/api/v1/search**', route =>
    route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: [{ title: 'Tea for two', videoId: 'abcdefghijk', lengthSeconds: seconds, videoThumbnails: [] }],
    }),
  );

  const page = await context.newPage();

  await openHere(page, id, 'Juno');
  await page.getByRole('button', { name: 'Open the jukebox' }).click();

  const link = page.getByRole('textbox', { name: 'YouTube link' });
  const song = page.getByTestId('pasted-song');

  await link.fill('https://www.youtube.com/watch?v=abcdefghijk');
  await expect(song).toContainText('Tea for two');
  await expect(song).toContainText('3:20');

  seconds = 400;
  await link.fill('');
  await expect(song).toHaveCount(0);
  await link.fill('https://www.youtube.com/watch?v=abcdefghijk');
  await expect(song).toContainText('6:40');
  await expect(page.locator('[data-buy=add]')).toHaveAttribute('aria-disabled', 'true');
});
