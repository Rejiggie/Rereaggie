import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { Page, expect, test } from '@playwright/test';
import {
  closeAll,
  drawnThere,
  isLocal,
  localContext,
  makeRoom,
  openHere,
  openThere,
  openTools,
  reaggie,
  testPicture,
  tools,
} from './jiggie-server';

test.skip(!isLocal, 'Needs a local Reaggie server: set REAGGIE_LOCAL to its origin.');

const shots = 'test-results/pictures';

test.beforeAll(() => {
  mkdirSync(shots, { recursive: true });
});

test.afterEach(({ browser }) => closeAll(browser));

const bingoRow = (page: Page) =>
  page.getByRole('dialog', { name: 'Actions' }).getByRole('button', { name: 'Bingo' });

const openBingo = (page: Page) =>
  expect(async () => {
    if (!(await bingoRow(page).isVisible()))
      await page.getByRole('button', { name: 'Actions', exact: true }).click();

    await bingoRow(page).click({ timeout: 2_000 });
  }).toPass();

test("the lobby lists the local server's public rooms and opens one", async ({ browser, baseURL }) => {
  test.setTimeout(120_000);

  const name = `lake ${Date.now().toString(36)}`;
  const { id } = await makeRoom({ name, listable: 'yes', tags: '["boats"]' });
  const context = await localContext(browser, baseURL!);
  const theirs = await context.newPage();
  const ours = await context.newPage();

  await openThere(theirs, id, 'Vesper');
  await expect(async () => {
    await ours.goto('./');
    await expect(ours.locator('.j-room-card', { hasText: name }).locator('.j-room-players')).toContainText(
      '1',
      { timeout: 10_000 },
    );
  }).toPass({ timeout: 60_000 });

  const card = ours.locator('.j-room-card', { hasText: name });

  await expect(card.locator('.j-room-pieces')).toContainText('24');
  await expect(card).toContainText('boats');
  await ours.screenshot({ path: join(shots, 'lobby-rejiggie.png') });

  const theirLobby = await context.newPage();

  await theirLobby.goto(reaggie);
  await theirLobby.screenshot({ path: join(shots, 'lobby-reaggie.png') });

  await card.click();
  await expect(ours).toHaveURL(new RegExp(`/rereaggie/#/${id}$`));
  await expect(ours.locator('rejiggie-roster')).toBeVisible({ timeout: 20_000 });
});

test('the list keeps up without a reload, by itself and by its button, the busiest room first', async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(180_000);

  const mark = Date.now().toString(36);
  const newPage = async () => (await localContext(browser, baseURL!)).newPage();
  const ours = await newPage();
  const cards = ours.locator('.j-room-card', { hasText: mark });
  const refresh = ours.getByRole('button', { name: 'Refresh' });

  await ours.goto('./');
  await expect(refresh).toBeVisible({ timeout: 20_000 });
  await expect(cards).toHaveCount(0);

  const quiet = await makeRoom({ name: `quiet ${mark}`, listable: 'yes' });

  await openThere(await newPage(), quiet.id, 'Vesper');
  await ours.bringToFront();
  await expect(cards).toHaveCount(1, { timeout: 60_000 });

  const busy = await makeRoom({ name: `busy ${mark}`, listable: 'yes' });

  for (const name of ['Juno', 'Hazel']) await openThere(await newPage(), busy.id, name);

  await ours.bringToFront();
  await expect(async () => {
    const asked = ours.waitForRequest(/\/api\/search/, { timeout: 2000 });

    await refresh.click();
    await asked;
    await expect(cards.locator('.j-room-players')).toContainText(['2', '1'], { timeout: 2000 });
  }).toPass({ timeout: 60_000 });
  await expect(cards.first()).toContainText('busy');
});

test('a key typed above the list brings the rooms hidden behind it, and they go again without it', async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(120_000);

  const key = Date.now().toString(36);
  const name = `cove ${key}`;
  const { id } = await makeRoom({ name, listable: 'no', key });
  const context = await localContext(browser, baseURL!);
  const inside = await context.newPage();
  const page = await context.newPage();
  const field = page.getByRole('textbox', { name: 'Key for hidden rooms' });
  const hidden = page.locator('.j-room-card', { hasText: name });

  await openHere(inside, id, 'Juno');
  await page.goto('./');
  await expect(page.locator('rejiggie-room-list')).toBeVisible();
  await expect(field).toHaveValue('');
  await expect(hidden).toHaveCount(0);

  await expect(async () => {
    await field.fill('');
    await field.press('Enter');
    await field.fill(key);
    await field.press('Enter');
    await expect(hidden).toHaveCount(1, { timeout: 5_000 });
  }).toPass({ timeout: 60_000 });
  await expect(page).toHaveURL(new RegExp(`[?&]key=${key}$`));

  await page.reload();
  await expect(field).toHaveValue(key);
  await expect(hidden).toHaveCount(1);

  await field.fill('');
  await field.blur();
  await expect(hidden).toHaveCount(0);
  await expect(page).not.toHaveURL(/key=/);
});

test('a room made with the form opens on both pages, with its maker as host', async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(120_000);

  const name = `form ${Date.now().toString(36)}`;
  const context = await localContext(browser, baseURL!);
  const ours = await context.newPage();
  const theirs = await context.newPage();
  const asked: string[] = [];

  ours.on('request', request => {
    if (request.method() === 'POST') asked.push(new URL(request.url()).pathname);
  });

  await ours.goto('./#/#new');
  await expect(ours.getByRole('button', { name: 'Create room' })).toBeDisabled();
  await expect(ours.getByRole('button', { name: 'Add pictures' })).toBeVisible();
  await expect(ours.getByRole('button', { name: 'Add generated' })).toHaveCount(0);
  await ours.getByRole('textbox', { name: 'Room name' }).fill(name);
  await ours
    .locator('rejiggie-puzzle-picker input[type=file]')
    .setInputFiles({ name: 'lake.png', mimeType: 'image/png', buffer: testPicture() });
  await ours.getByLabel('Pieces', { exact: true }).fill('24');
  await ours.getByLabel('Pieces', { exact: true }).blur();
  for (const rule of ['Solving by stacking', 'No voting to kick', 'No player scores'])
    await expect(ours.getByRole('switch', { name: rule })).not.toBeChecked();
  await ours.getByRole('switch', { name: 'No advanced selection tools' }).click();
  await ours.getByRole('switch', { name: 'Private' }).check();
  await ours.screenshot({ path: join(shots, 'new-room-rejiggie.png'), fullPage: true });
  await ours.getByRole('button', { name: 'Create room' }).click();

  await expect(ours).toHaveURL(/\/rereaggie\/#\/\w+$/, { timeout: 20_000 });
  expect(asked.length).toBeGreaterThan(0);
  await expect(ours.locator('rejiggie-roster')).toBeVisible({ timeout: 20_000 });

  const room = new URL(ours.url()).hash.split('/').at(-1)!;

  await openThere(theirs, room, 'Vesper');
  await expect(ours.locator('rejiggie-roster')).toContainText('Vesper', { timeout: 20_000 });
  await openTools(ours);
  await expect(tools(ours).getByRole('switch', { name: 'No advanced selection tools' })).toBeChecked();
  for (const rule of ['Solving by stacking', 'No voting to kick'])
    await expect(tools(ours).getByRole('switch', { name: rule })).not.toBeChecked();
  await ours.keyboard.press('Escape');
  await ours.screenshot({ path: join(shots, 'made-room-rejiggie.png') });
  await theirs.screenshot({ path: join(shots, 'made-room-reaggie.png') });

  const again = await context.newPage();
  const selecting = again.getByRole('switch', { name: 'No advanced selection tools' });

  await again.goto('./#/#new');
  await expect(again.getByText('Settings of your last room')).toBeVisible();
  await expect(selecting).toBeChecked();
  await expect(again.getByLabel('Pieces', { exact: true })).toHaveValue('24');
  await expect(again.getByRole('textbox', { name: 'Room name' })).toHaveValue('');
  await again.getByRole('button', { name: 'Standard settings' }).click();
  await expect(selecting).not.toBeChecked();
});

test("a bingo card is the same on Reaggie's page, changes once, and a full line takes a picture", async ({
  browser,
  baseURL,
}) => {
  const context = await localContext(browser, baseURL!);
  const [ours, theirs] = [await context.newPage(), await context.newPage()];
  const squares = ours.getByTestId('jiggie-bingo-card').getByRole('button');

  await ours.goto('./#/bingo');
  await expect(squares).toHaveCount(25);
  await ours.getByRole('button', { name: 'Change the card' }).click();
  await squares.nth(6).click();
  await ours.getByRole('combobox', { name: 'Square 7' }).click();

  const choice = ours.getByRole('option').nth(1);
  const chosen = (await choice.innerText()).trim();

  await choice.click();
  await expect(squares.nth(6)).toHaveText(chosen);
  await ours.getByRole('button', { name: 'Save card' }).click();
  await expect(ours.getByText('Your card is saved.')).toBeVisible();
  await expect(ours.getByRole('button', { name: 'Change the card' })).toHaveCount(0);

  const code = await ours.getByLabel('Bingo code').inputValue();

  await theirs.goto(`${reaggie}/bingo?token=${code}`);
  await expect(theirs.getByRole('button', { name: chosen, exact: true })).toBeVisible();
  await ours.screenshot({ path: join(shots, 'bingo-rejiggie.png') });
  await theirs.screenshot({ path: join(shots, 'bingo-reaggie.png') });

  await ours.route(/\/api\/bingo\?/, async route => {
    const answer = await route.fetch();
    const card = (await answer.json()) as { grid: object[] };

    card.grid = card.grid.map((square, at) => ({ ...square, checked: at < 5 }));
    await route.fulfill({ response: answer, json: card });
  });
  await ours.getByRole('button', { name: 'Load' }).click();
  await expect(ours.getByRole('heading', { name: 'Bingo!' })).toBeVisible();
  await expect(squares.locator('fa-icon')).toHaveCount(5);

  const sent = ours.waitForRequest(/\/api\/bingoimg$/);

  await ours
    .getByTestId('jiggie-bingo-icon')
    .locator('input[type=file]')
    .setInputFiles({ name: 'lake.png', mimeType: 'image/png', buffer: testPicture() });
  expect((await sent).postData()).toContain(code);
  await expect(ours.getByText("That didn't work.").first()).toBeVisible();
});

test("a card's link shows that card, and this browser keeps its own until told otherwise", async ({
  browser,
  baseURL,
}) => {
  const context = await localContext(browser, baseURL!);
  const page = await context.newPage();
  const field = page.getByLabel('Bingo code');
  const kept = () => page.evaluate(() => localStorage.getItem('rejiggie-reaggie-bingo-token'));

  await page.goto('./#/bingo');
  await expect(field).not.toHaveValue('');

  const own = await field.inputValue();

  await page.goto('./#/bingo?token=r-night-line');
  await expect(field).toHaveValue('r-night-line');
  await expect(page.getByTestId('jiggie-bingo-card').getByRole('button')).toHaveCount(25);
  await expect(page).toHaveURL(/\/rereaggie\/#\/bingo$/);
  expect(await kept()).toBe(own);
  await page.getByRole('button', { name: 'Load' }).click();
  await expect.poll(kept).toBe('r-night-line');
});

test('a bingo code typed while the first card is still on its way stays, and loads its own card', async ({
  browser,
  baseURL,
}) => {
  const context = await localContext(browser, baseURL!);
  const page = await context.newPage();
  const field = page.getByLabel('Bingo code');
  let release: () => void = () => undefined;
  const typed = new Promise<void>(resolve => (release = resolve));

  await page.route(/\/api\/bingo$/, async route => {
    await typed;
    await route.continue();
  });
  await page.goto('./#/bingo');
  await field.fill('r-night-line');
  release();
  await expect(page.getByTestId('jiggie-bingo-card').getByRole('button')).toHaveCount(25);
  await expect(field).toHaveValue('r-night-line');

  const loaded = page.waitForRequest(/\/api\/bingo\?token=r-night-line$/);

  await page.getByRole('button', { name: 'Load' }).click();
  await loaded;
  await expect(field).toHaveValue('r-night-line');
});

test('the marked tab follows the address, also with the back button', async ({ browser, baseURL }) => {
  const page = await (await localContext(browser, baseURL!)).newPage();
  const marked = page.getByRole('tab', { selected: true });

  await page.goto('./');
  await expect(marked).toHaveText('Public rooms');
  await page.evaluate(() => (location.hash = '#/#new'));
  await expect(marked).toHaveText('New room');
  await expect(page.locator('rereaggie-new-jiggie-room')).toBeVisible();
  await page.goBack();
  await expect(marked).toHaveText('Public rooms');
  await expect(page.locator('rereaggie-new-jiggie-room')).toBeHidden();
});

test('the front page has two tabs, and its footer leads to three pages and back', async ({
  browser,
  baseURL,
}) => {
  const page = await (await localContext(browser, baseURL!)).newPage();
  const tabs = page.getByRole('tab');

  await page.goto('./');

  for (const [link, address] of [
    ['Account', 'account'],
    ['My puzzles', 'puzzles'],
    ['Bingo', 'bingo'],
  ]) {
    for (const back of [
      () => page.getByRole('link', { name: 'Back to the lobby' }).click(),
      () => page.goBack(),
    ]) {
      await expect(tabs).toHaveText(['Public rooms', 'New room']);
      await page.locator('rejiggie-footer').getByRole('link', { name: link, exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`/rereaggie/#/${address}$`));
      await expect(page.getByTestId(`${address}-page`)).toBeVisible();
      await back();
      await expect(page).toHaveURL(/\/rereaggie\/(#\/)?$/);
    }
  }
});

test('a card without squares says so, and its code is kept neither here nor in a room', async ({
  browser,
  baseURL,
}) => {
  const context = await localContext(browser, baseURL!);
  const page = await context.newPage();
  const field = page.getByLabel('Bingo code');
  const empty = page.getByTestId('jiggie-bingo-empty');
  const kept = () => page.evaluate(() => localStorage.getItem('rejiggie-reaggie-bingo-token'));
  const asked: string[] = [];

  await context.route(/\/api\/bingo(\?|$)/, route => {
    const code = new URL(route.request().url()).searchParams.get('token') ?? '';

    asked.push(code);

    return route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: { token: code || 'r-new-card', editable: true, grid: [] },
    });
  });
  await page.goto('./#/rules');
  await page.evaluate(() => localStorage.setItem('rejiggie-reaggie-bingo-token', 'r-empty'));
  await page.goto('./#/bingo');
  await expect(empty).toBeVisible();
  await expect(page.getByRole('button', { name: 'Change the card' })).toHaveCount(0);
  await expect(page.getByText('Get a bingo to add an avatar')).toHaveCount(0);
  await expect(field).toHaveValue('');
  expect(await kept()).toBeFalsy();
  expect(asked).toEqual(['r-empty']);

  await page.reload();
  await expect(empty).toBeVisible();
  expect(await kept()).toBeFalsy();
  expect(asked).toEqual(['r-empty', '']);

  await page.reload();
  await expect(empty).toBeVisible();
  expect(asked).toEqual(['r-empty', '']);

  await page.getByRole('button', { name: 'Load' }).click();
  await expect.poll(() => asked).toEqual(['r-empty', '', '']);

  await field.fill('r-typed');
  await page.getByRole('button', { name: 'Load' }).click();
  await expect.poll(() => asked.at(-1)).toBe('r-typed');
  await expect(empty).toBeVisible();
  await expect(field).toHaveValue('r-typed');
  expect(await kept()).toBeFalsy();

  const { id } = await makeRoom();

  await page.evaluate(() => localStorage.setItem('rejiggie-reaggie-bingo-token', 'r-empty'));
  await openHere(page, id, 'Juno');
  await openBingo(page);
  await page.getByRole('button', { name: 'Check my card now' }).click();
  await expect(empty).toBeVisible();
  await expect.poll(kept).toBeFalsy();

  const before = asked.length;

  await page.reload();
  await openBingo(page);
  await expect(empty).toBeVisible();
  expect(asked).toHaveLength(before);
});

test('a line that fills up during play is told to its player alone, and stands on its row', async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(90_000);

  const context = await localContext(browser, baseURL!);
  const [ours, theirs] = [await context.newPage(), await context.newPage()];
  const { id, secret } = await makeRoom();
  const told = ours.getByText('Bingo! Filled on your card: the diagonal from the top left.');
  let full = false;

  await ours.route(/\/api\/bingo\?/, async route => {
    const answer = await route.fetch();
    const card = (await answer.json()) as { grid: object[] };

    card.grid = card.grid.map((square, at) => ({ ...square, checked: full && at % 6 === 0 }));
    await route.fulfill({ response: answer, json: card });
  });
  await ours.addInitScript(() => localStorage.setItem('rejiggie-reaggie-bingo-token', 'r-night-line'));
  await openHere(ours, id, 'Juno', secret);
  await openThere(theirs, id, 'Vesper');
  await drawnThere(theirs);

  const look = ours.getByRole('button', { name: 'Check my card now' });
  const expectOneOnTheRow = async () => {
    await ours.getByRole('button', { name: 'Actions', exact: true }).click();
    await expect(bingoRow(ours)).toContainText('1');
  };

  await openBingo(ours);
  await look.click();
  await expect(ours.getByTestId('jiggie-bingo-card').getByRole('button')).toHaveCount(25);
  await expect(told).toHaveCount(0);

  full = true;
  await look.click();
  await expect(told).toBeVisible();
  await expect(theirs.getByText(/bingo/i)).toHaveCount(0);

  await expect(ours.getByTestId('jiggie-bingo-card').locator('[data-won]')).toHaveCount(5);
  await ours.screenshot({ path: join(shots, 'bingo-told-rejiggie.png') });
  await expectOneOnTheRow();

  await ours.reload();
  await ours.locator('rejiggie-roster').waitFor();
  await openBingo(ours);
  await look.click();
  await expectOneOnTheRow();
  await expect(told).toHaveCount(0);
});

test('pictures earned with a full bingo line show by the name in a room, on both pages', async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(90_000);

  const context = await localContext(browser, baseURL!);
  const code = 'r-night-line';
  const { grid } = (await (await context.request.get(`${reaggie}/api/bingo?token=${code}`)).json()) as {
    grid: { checked: boolean }[];
  };

  test.skip(
    !grid.slice(0, 5).every(square => square.checked),
    `Needs the first row of the card ${code} to have happened on the local server.`,
  );

  const [ours, theirs] = [await context.newPage(), await context.newPage()];
  const lake = { name: 'lake.png', mimeType: 'image/png', buffer: testPicture() };

  await ours.goto('./#/bingo');
  await expect(ours.getByLabel('Bingo code')).not.toHaveValue('');
  await ours.getByLabel('Bingo code').fill(code);
  await ours.getByRole('button', { name: 'Load' }).click();
  await expect(ours.getByTestId('jiggie-bingo-card').locator('[data-won]')).toHaveCount(5);
  await theirs.goto(`${reaggie}/bingo?token=${code}`);
  await expect(theirs.getByText('Bingo Completed!')).toBeVisible();

  for (const [field, path] of [
    ['jiggie-bingo-icon', 'bingoimg'],
    ['jiggie-bingo-banner', 'bingobanner'],
  ]) {
    const answered = ours.waitForResponse(new RegExp(`/api/${path}$`));

    await ours.getByTestId(field).locator('input[type=file]').setInputFiles(lake);
    expect((await answered).status()).toBe(200);
    await expect(ours.getByTestId(field).getByText('Saved.', { exact: true })).toBeVisible();
  }

  await ours.screenshot({ path: join(shots, 'bingo-won-rejiggie.png') });

  const { id, secret } = await makeRoom();

  await openHere(ours, id, 'Juno', secret);
  await openThere(theirs, id, 'Vesper');
  await drawnThere(theirs);
  await expect(ours.locator('rejiggie-roster img[src*="bingo_rewards"]').first()).toBeVisible();
  await expect(theirs.locator('[href*="bingo_rewards"]').first()).toBeVisible();
  await expect(theirs.locator('[style*="bingo_rewards"]').first()).toBeVisible();
  await ours.screenshot({ path: join(shots, 'bingo-room-rejiggie.png') });
  await theirs.screenshot({ path: join(shots, 'bingo-room-reaggie.png') });
});

test('the front page of these rooms leads to the comics and the rules, and those lead back to it', async ({
  browser,
  baseURL,
}) => {
  const page = await (await localContext(browser, baseURL!)).newPage();
  const links = () =>
    page
      .locator('a[href]')
      .evaluateAll(all => all.map(link => link.getAttribute('href')!).filter(href => href.startsWith('#')));

  await page.goto('./');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Re:reaggie. For fun.');
  expect((await links()).sort()).toEqual([
    '#/account',
    '#/bingo',
    '#/lorecomics',
    '#/puzzles',
    '#/rereaggie-feedback',
    '#/rules',
  ]);

  await page.getByTestId('footer-lore').click();
  await expect(page).toHaveURL(/\/rereaggie\/#\/lorecomics$/);
  await expect(page).toHaveTitle('Re:reaggie');
  await expect(page.getByTestId('lore-intro')).toContainText('ToJ');

  await page.getByTestId('footer-rules').click();
  await expect(page).toHaveURL(/\/rereaggie\/#\/rules$/);
  await expect(page.getByRole('heading', { name: 'Platform rules' })).toBeVisible();
  await expect(page.getByTestId('rules-contact').getByRole('link')).toHaveText('jiggie-contact@proton.me');

  await page.getByRole('link', { name: 'Back to the lobby' }).click();
  await expect(page).toHaveURL(/\/rereaggie\/(#\/)?$/);
  await expect(page).toHaveTitle('Re:reaggie');

  await page.goto('./#/no/such');
  await expect(page.getByRole('tab', { selected: true })).toHaveText('Public rooms');
  await expect(page).toHaveURL(/\/rereaggie\/(#\/)?$/);
});

test('the comics of the server are read on the page of the lore comics', async ({ browser, baseURL }) => {
  const page = await (await localContext(browser, baseURL!)).newPage();
  const comic = testPicture(620, 1088);
  const told = [
    { filepath: '/theirs-3.webp', description: 'Third, <a href="https://example.org/">a link</a>' },
    { filepath: '/theirs-2.webp', description: 'Second' },
    { filepath: '/1.png.webp', description: 'First' },
  ];

  await page.route(/\/api\/comic$/, route =>
    route.fulfill({ json: told, headers: { 'access-control-allow-origin': '*' } }),
  );
  await page.route(/\/assets\/comics\/(1\.png|theirs-\d)\.webp$/, route =>
    route.fulfill({ body: comic, contentType: 'image/png' }),
  );
  await page.goto('./');
  await page.getByTestId('footer-lore').click();

  const counter = page.getByTestId('lore-counter');
  const description = page.getByTestId('lore-description');
  const drawn = (image: string) =>
    expect
      .poll(() => page.getByTestId(image).evaluate(element => (element as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0);

  await expect(counter).toHaveText('Page 1 of 3');
  await expect(description).toHaveText('First');
  await drawn('lore-page');
  await drawn('lore-banner');
  await expect(page.getByTestId('lore-strip').locator('img').first()).toHaveAttribute('src', /01-xs\.avif$/);
  await page.getByTestId('lore-next').click();
  await expect(description).toHaveText('Second');
  await page.getByTestId('lore-previous').click();
  await expect(counter).toHaveText('Page 1 of 3');
  await page.getByRole('button', { name: 'Comic 2', exact: true }).click();
  await expect(counter).toHaveText('Page 2 of 3');
  await page.keyboard.press('End');
  await expect(description.getByRole('link', { name: 'a link' })).toHaveAttribute(
    'href',
    'https://example.org/',
  );
  await page.keyboard.press('Home');
  await expect(counter).toHaveText('Page 1 of 3');
  await page.getByRole('link', { name: 'Back to the lobby' }).click();
  await expect(page).toHaveURL(/\/rereaggie\/(#\/)?$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Re:reaggie. For fun.');
});

for (const width of [320, 353, 360, 384, 400])
  test(`the title stands whole between the mascots on a phone ${width} wide`, async ({
    browser,
    baseURL,
  }) => {
    const page = await (await localContext(browser, baseURL!)).newPage();

    await page.setViewportSize({ width, height: 740 });
    await page.goto('./');

    const title = page.getByRole('heading', { level: 1 });

    await expect(title).toBeVisible();
    expect(await title.evaluate(heading => heading.scrollWidth - heading.clientWidth)).toBeLessThanOrEqual(0);
  });

test('the foot of the page says what their server counts, and the list shows all it names', async ({
  browser,
  baseURL,
}) => {
  const context = await localContext(browser, baseURL!);
  const page = await context.newPage();
  const room = { pieces: 24, sets: 1, completion: 0.5, tags: [] };

  await context.route('**/stats', route =>
    route.fulfill({ json: { active: 12, unique_players: 34, freespace: '123G' } }),
  );
  await context.route('**/api/search*', route =>
    route.fulfill({
      json: [
        { ...room, id: 'harbor', name: 'harbor', players: 2 },
        { ...room, id: 'garden', name: 'garden', players: 0 },
        { ...room, id: 'night', name: 'night', players: 1, nsfw: true },
      ],
    }),
  );
  await page.goto('./');
  await expect(page.getByTestId('footer-rooms')).toHaveText('12 active rooms');
  await expect(page.getByTestId('footer-players')).toHaveText('34 players');
  await expect(page.getByTestId('footer-space')).toHaveText('123 GB free');
  await expect(page.locator('.j-room-card')).toHaveCount(2);
  await expect(page.getByRole('switch', { name: 'Show empty rooms' })).toHaveCount(0);
  await expect(page.getByRole('switch', { name: 'NSFW' })).toBeVisible();
  await expect(page.getByTestId('hidden-nsfw')).toHaveText('1');
});

test('a room of Voronoi pieces made with the form opens on both pages', async ({ browser, baseURL }) => {
  test.setTimeout(90_000);

  const context = await localContext(browser, baseURL!);
  const [ours, theirs] = [await context.newPage(), await context.newPage()];

  await ours.goto('./#/#new');
  await ours
    .locator('rejiggie-puzzle-picker input[type=file]')
    .setInputFiles({ name: 'lake.png', mimeType: 'image/png', buffer: testPicture() });
  await ours.getByLabel('Pieces', { exact: true }).fill('24');
  await ours.getByLabel('Pieces', { exact: true }).blur();
  await ours.getByRole('switch', { name: 'Private' }).check();
  await ours.getByRole('switch', { name: 'Voronoi pieces' }).click();

  const square = ours.getByRole('switch', { name: 'Rectangular pieces' });

  await expect(square).toBeDisabled();
  await square.hover();
  await expect(ours.locator('.j-note')).toHaveText('Not for Voronoi pieces.');
  await ours.getByRole('button', { name: 'Create room' }).click();
  await expect(ours).toHaveURL(/\/rereaggie\/#\/\w+$/, { timeout: 20_000 });
  await expect(ours.locator('rejiggie-roster')).toBeVisible({ timeout: 20_000 });
  await openThere(theirs, new URL(ours.url()).hash.split('/').at(-1)!, 'Vesper');
  await drawnThere(theirs);
  await expect(ours.locator('rejiggie-tabletop')).toBeVisible();
  await expect(ours.getByText("can't be shown here yet")).toHaveCount(0);
  await ours.screenshot({ path: join(shots, 'voronoi-rejiggie.png') });
  await theirs.screenshot({ path: join(shots, 'voronoi-reaggie.png') });
});

test("opening the lobby asks for the rooms, their numbers and a warning, and not for another page's things", async ({
  browser,
  baseURL,
}) => {
  const page = await (await localContext(browser, baseURL!)).newPage();
  const asked: string[] = [];

  page.on('request', request => {
    const { origin, pathname } = new URL(request.url());

    if (origin === new URL(baseURL!).origin && !pathname.startsWith('/rereaggie/')) asked.push(pathname);
  });
  await page.goto('./');
  await expect.poll(() => [...asked].sort()).toEqual(['/api/search', '/banned', '/stats']);
  await page.waitForTimeout(2000);
  expect([...asked].sort()).toEqual(['/api/search', '/banned', '/stats']);

  await page.locator('rejiggie-footer').getByRole('link', { name: 'Bingo' }).click();
  await expect.poll(() => asked).toContain('/api/bingo');
});

const christmasMascots = /\/assets\/mascots\/(jig-chan-(deer|sweater)|gie-chan-(santa|gift))\//;

test('in December the card and the Christmas mascots are there, and the card stays put away', async ({
  browser,
  baseURL,
}) => {
  const page = await (await localContext(browser, baseURL!)).newPage();
  const asked: string[] = [];
  const toggle = page.getByRole('button', { name: 'Season banner' });

  page.on('request', request => asked.push(request.url()));
  await page.clock.setFixedTime(new Date(2026, 11, 10, 12));
  await page.goto('./');
  await expect(page.getByTestId('season-banner')).toBeVisible();
  await expect.poll(() => asked.some(url => christmasMascots.test(url))).toBe(true);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await page.reload();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
});

test('in July there is no card and no Christmas mascot', async ({ browser, baseURL }) => {
  const page = await (await localContext(browser, baseURL!)).newPage();
  const asked: string[] = [];

  page.on('request', request => asked.push(request.url()));
  await page.clock.setFixedTime(new Date(2027, 6, 20, 12));
  await page.goto('./');
  await expect(page.getByTestId('mascot')).toHaveCount(2);
  await page.waitForTimeout(2000);
  await expect(page.getByTestId('banner')).toHaveCount(0);
  expect(asked.filter(url => christmasMascots.test(url))).toEqual([]);
});
