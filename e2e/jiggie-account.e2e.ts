import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { BrowserContext, Page, expect, test } from '@playwright/test';
import {
  closeAll,
  isLocal,
  lines,
  localContext,
  makeRoom,
  openHere,
  openTools,
  reaggie,
  say,
  saying,
  tools,
} from './jiggie-server';

test.skip(!isLocal, 'Needs a local Reaggie server: set REAGGIE_LOCAL to its origin.');

const shots = 'test-results/pictures';

test.beforeAll(() => {
  mkdirSync(shots, { recursive: true });
});

test.afterEach(({ browser }) => closeAll(browser));

const muted = (page: Page) => page.getByTestId('jiggie-mutelist');

async function newAccount(context: BrowserContext, name: string): Promise<Page> {
  const page = await context.newPage();

  await page.goto('./#/account');
  await page.getByRole('button', { name: 'New account' }).click();
  await page.getByRole('textbox', { name: 'Display name' }).fill(name);
  await page.getByRole('textbox', { name: 'Display name' }).press('Enter');

  return page;
}

const codeOf = (page: Page) => page.evaluate(() => localStorage.getItem('rejiggie-reaggie-token') ?? '');

async function accountThere(page: Page, token: string) {
  await page.addInitScript(code => {
    localStorage.setItem('tokens', JSON.stringify([{ name: 'e2e', val: code }]));
    localStorage.setItem('selected_token', code);
  }, token);
  await page.goto(`${reaggie}/account`);
}

test('whom an account muted is on both pages, and either page takes them off', async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(120_000);

  const { id } = await makeRoom();
  const [ours, second, there] = await Promise.all([1, 2, 3].map(() => localContext(browser, baseURL!)));
  const account = await newAccount(ours, 'Juno of two pages');
  const token = await codeOf(account);
  const [room, milo, theirs] = await Promise.all([ours, second, there].map(context => context.newPage()));

  await openHere(room, id, 'Nobody');
  await openHere(milo, id, 'Milo');
  await expect(milo.locator('rejiggie-roster')).toContainText('Juno of two pages', { timeout: 20_000 });

  await room.locator('rejiggie-roster').getByRole('button', { name: 'Milo' }).click();
  await room.getByTestId('player-menu').getByRole('button', { name: 'Mute in every room…' }).click();
  await room.getByRole('button', { name: 'Only their address' }).click();
  await expect(lines(room)).toContainText('Success');
  await say(milo, 'unheard');
  await expect(lines(milo)).toContainText('unheard');
  await expect(lines(room)).not.toContainText('unheard');

  await expect(async () => {
    await account.reload();
    await expect(muted(account)).toContainText('Milo', { timeout: 5000 });
  }).toPass();

  await expect(muted(account)).toContainText('Only their address');
  await account.screenshot({ path: join(shots, 'account-rejiggie.png'), fullPage: true });

  await accountThere(theirs, token);
  await expect(theirs.getByText('Milo')).toBeVisible();
  await theirs.screenshot({ path: join(shots, 'account-reaggie.png'), fullPage: true });

  await muted(account).getByRole('button', { name: 'Unmute' }).click();
  await expect(muted(account)).not.toContainText('Milo');
  await theirs.reload();
  await expect(theirs.getByText('No muted users')).toBeVisible();

  await expect(async () => {
    await say(milo, 'heard again');
    await expect(lines(room)).toContainText('heard again', { timeout: 2000 });
  }).toPass({ timeout: 20_000 });
});

test('an account made there is taken in here by its key, with its name', async ({ browser, baseURL }) => {
  const token = `e2e-${Date.now()}`;
  const page = await (await localContext(browser, baseURL!)).newPage();

  await fetch(`${reaggie}/api/token/${token}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Vesper' }),
  });
  await page.goto('./#/account');
  await page.getByLabel('An account key or a jiggie.fun export').fill(token);
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByTestId('jiggie-account')).toHaveText(['Vesper']);
  await expect(page.getByRole('textbox', { name: 'Display name' })).toHaveValue('Vesper');

  await page.getByRole('button', { name: 'New account' }).click();
  await expect(page.getByTestId('jiggie-account')).toHaveCount(2);
  await page.getByTestId('jiggie-account').first().click();
  expect(await codeOf(page)).toBe(token);

  await page.getByRole('button', { name: 'Take off this browser' }).click();
  await page.getByRole('button', { name: 'Take it off' }).click();
  await expect(page.getByTestId('jiggie-account')).toHaveCount(1);
  expect(await codeOf(page)).toBe('');
});

test('rights given for all later rooms hold in the next one', async ({ browser, baseURL }) => {
  test.setTimeout(180_000);

  const [hosts, friends] = await Promise.all([1, 2].map(() => localContext(browser, baseURL!)));
  const account = await newAccount(hosts, 'Juno');
  const token = await codeOf(account);

  await newAccount(friends, 'Vesper');

  const first = await makeRoom({ token });
  const [host, friend] = await Promise.all([hosts, friends].map(context => context.newPage()));

  await openHere(host, first.id, 'Juno', first.secret);
  await openHere(friend, first.id, 'Vesper');
  await openTools(host);
  await tools(host).getByRole('button', { name: 'Give rights' }).click();
  await tools(host).getByRole('checkbox', { name: 'Slow mode' }).check();
  await tools(host).getByRole('checkbox', { name: 'In all my rooms from now on' }).check();
  await tools(host).getByRole('button', { name: 'Give these' }).click();

  await expect(async () => {
    await account.reload();
    await expect(account.getByTestId('jiggie-trustees')).toContainText('Vesper', { timeout: 2000 });
  }).toPass({ timeout: 15_000 });
  await expect(account.getByTestId('jiggie-trustees')).toContainText('Slow mode');

  const next = await makeRoom({ token });

  await openHere(friend, next.id, 'Vesper');
  await openTools(friend);
  await expect(tools(friend).getByRole('button', { name: /slow mode/i })).toBeEnabled({ timeout: 20_000 });
  await expect(tools(friend).getByRole('button', { name: 'Restart the room' })).toBeDisabled();
});

test('who asks to follow is let in by a press, or unasked for what everybody may', async ({
  browser,
  baseURL,
}) => {
  const { id } = await makeRoom();
  const context = await localContext(browser, baseURL!);
  const sent: string[] = [];

  await saying(context, [{ type: 'followreq', origin: 0, events: 5, rid: 'e2e-request' }]);

  const page = await context.newPage();

  page.on('websocket', socket => socket.on('framesent', ({ payload }) => sent.push(String(payload))));
  await openHere(page, id, 'Juno');

  const card = page.getByTestId('follow-request');

  await expect(card).toContainText('You make a public room');
  await expect(card).toContainText('You join a public room');
  await page.screenshot({ path: join(shots, 'follow-request.png') });
  await card.getByRole('button', { name: 'Accept' }).click();
  await expect(card).toHaveCount(0);
  await expect(lines(page)).toContainText("Couldn't find the request");

  const account = await newAccount(context, 'Juno');

  await account.getByRole('switch', { name: 'You make a public room' }).check();
  await account.getByRole('switch', { name: 'You join a public room' }).check();
  await page.reload();
  await expect(lines(page)).toContainText("Couldn't find the request", { timeout: 20_000 });
  await expect(card).toHaveCount(0);
});
