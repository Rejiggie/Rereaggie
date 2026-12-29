import { type BrowserContext, type Page, expect, test } from '@playwright/test';
import { type TabletopLike, counts } from './board';
import { video } from './films';
import {
  closeAll,
  inPlaceButTheLast,
  isLocal,
  layLast,
  localContext,
  makeRoom,
  openHere,
  roomOf,
  saying,
  testPicture,
} from './jiggie-server';

test.skip(!isLocal, 'Needs a local Reaggie server: set REAGGIE_LOCAL to its origin.');

const refusals = new WeakMap<BrowserContext, string[]>();

test.afterEach(async ({ browser }) => {
  const refused = browser.contexts().flatMap(context => refusals.get(context) ?? []);

  await closeAll(browser);
  expect(refused).toEqual([]);
});

function listen(context: BrowserContext): string[] {
  const refused: string[] = [];

  context.on('console', message => {
    if (/Content Security Policy/.test(message.text())) refused.push(message.text());
  });
  refusals.set(context, refused);

  return refused;
}

const seeThrough = {
  name: 'glass.webm',
  mimeType: 'video/webm',
  buffer: Buffer.from(
    [
      'GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAKaEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZU',
      'rmtTrIHGTbuMU6uEElTDZ1OsggEmTbuMU6uEHFO7a1OsggKE7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
      'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmoCrXsYMPQkBNgIRM',
      'YXZmV0GETGF2ZkSJiECPQAAAAAAAFlSua9uuAQAAAAAAAFLXgQFzxYgAAAAAAAAAAZyBACK1nIN1bmSIgQCGhVZfVlA5g4EBI+OD',
      'hA7msoDglLCBQLqBMJqBAlPAgQFVsIRVuYEBVe6BAewBAAAAAAAAAgAAElTDZ9Rzc9FjwItjxYgAAAAAAAAAAWfInEWjh0VOQ09E',
      'RVJEh49MYXZjIGxpYnZweC12cDlnyKFFo4hEVVJBVElPTkSHkzAwOjAwOjAxLjAwMDAwMDAwMAAfQ7Z1QP/ngQCg3qGugQAAAIJJ',
      'g0IAA/AC9gA4JBwYQgAAMGAAABO///ePAAAj////8xA3////+ntAAHWhq6ap7oEBpaSCSYNCAAPwAvYAOCQcGEIAADBgAAAop///',
      'r4ex///c41AAAACgsqGTgQD6AIYAQJKcAElAAAMgAABUcHWhlqaU7oEBpY+GAECSnABJQAADIAAAVHD7gv8GoLKhk4EB9ACGAECS',
      'nABKwAADIAAAVHB1oZamlO6BAaWPhgBAkpwASsAAAyAAAFRw+4L/BqCyoZOBAu4AhgBAkpwAScAAAyAAAFRwdaGWppTugQGlj4YA',
      'QJKcAEnAAAMgAABUcPuC/wYcU7trkbuPs4EAt4r3gQHxggF/8IED',
    ].join(''),
    'base64',
  ),
};

const picture = { name: 'lake.png', mimeType: 'image/png', buffer: testPicture() };

async function begin(page: Page, files: { name: string; mimeType: string; buffer: Buffer }[]) {
  await page.goto('./#/#new');
  await page.getByRole('textbox', { name: 'Room name' }).fill('lake');
  await page.locator('rejiggie-puzzle-picker input[type=file]').setInputFiles(files);
  await page.getByLabel('Pieces', { exact: true }).fill('24');
  await page.getByLabel('Pieces', { exact: true }).blur();
  await page.getByRole('switch', { name: 'Private' }).check();
}

async function make(page: Page) {
  await page.getByRole('button', { name: 'Create room' }).click();
  await expect.poll(() => roomOf(page).catch(() => undefined), { timeout: 30_000 }).toBeTruthy();
  await expect
    .poll(
      () =>
        counts(page).then(
          ({ pieces }) => pieces,
          () => 0,
        ),
      { timeout: 20_000 },
    )
    .toBe(24);
}

test('the browser refuses an address the page has no need of', async ({ browser, baseURL }) => {
  const context = await localContext(browser, baseURL!);
  const refused = listen(context);
  const page = await context.newPage();

  await page.goto('./');
  await expect(page.getByRole('heading', { name: 'Re:reaggie' })).toBeVisible();
  expect(refused).toEqual([]);

  await page.evaluate(() => fetch('https://elsewhere.example/').catch(() => undefined));
  await page.evaluate(() => {
    const script = document.createElement('script');

    script.textContent = 'window.name = "ran"';
    document.head.append(script);
  });
  await expect.poll(() => refused.join()).toContain('elsewhere.example');
  await expect.poll(() => refused.join()).toContain('inline script');
  expect(await page.evaluate(() => window.name)).toBe('');
  refused.length = 0;
});

test('every page outside the rooms loads all it needs', async ({ browser, baseURL }) => {
  const context = await localContext(browser, baseURL!);

  listen(context);

  const page = await context.newPage();

  for (const place of ['', '#new', 'puzzles', 'bingo', 'account', 'lorecomics', 'rules']) {
    await page.goto(`./#/${place}`);
    await expect(page.getByRole('heading').first()).toBeVisible();
    await page.waitForLoadState('networkidle');
  }
});

test("a player's own script lays the pieces of a new room", async ({ browser, baseURL }) => {
  test.setTimeout(120_000);

  const context = await localContext(browser, baseURL!);

  listen(context);

  const page = await context.newPage();

  await begin(page, [picture]);
  await page.getByRole('button', { name: 'Open the board studio' }).click();
  await expect.poll(async () => (await counts(page).catch(() => undefined))?.pieces).toBe(24);
  await page.getByRole('button', { name: 'Script', exact: true }).first().click();

  const code = page.getByTestId('studio-code');
  const field = code.getByRole('textbox', { name: 'Script', exact: true });
  const width = () =>
    page.evaluate(() => {
      const debug = window as unknown as { ng: { getComponent(el: Element): { tabletop: TabletopLike } } };
      const { pieces } = debug.ng.getComponent(document.querySelector('rejiggie-tabletop')!).tabletop;

      const all = pieces.map(({ x }) => x);

      return Math.max(...all) - Math.min(...all);
    });

  expect(await width()).toBeGreaterThan(100);
  await field.fill(
    'function spread(groups) {\n  groups.forEach((group, at) => { group.x = 0; group.y = at * 400; });\n}',
  );
  await expect.poll(width, { timeout: 20_000 }).toBeLessThan(1);

  await field.fill("function spread(groups) {\n  throw new Error('no tea for ' + groups.length);\n}");
  await expect(code.locator('rejiggie-script-field')).toContainText('no tea for 24', { timeout: 20_000 });
});

test('a video becomes a puzzle, and a room alone keeps its picture', async ({ browser, baseURL }) => {
  test.setTimeout(180_000);

  const context = await localContext(browser, baseURL!);

  listen(context);

  const page = await context.newPage();

  await begin(page, [video('webm')]);
  await make(page);

  await begin(page, [picture]);
  await page.getByRole('switch', { name: 'Play alone' }).click();
  await make(page);
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('menuitem', { name: 'Download the pictures' }).click(),
  ]);
});

test('a video that can be seen through is taken', async ({ browser, baseURL }) => {
  const context = await localContext(browser, baseURL!);

  listen(context);

  const page = await context.newPage();

  await page.goto('./#/#new');
  await page.locator('rejiggie-puzzle-picker input[type=file]').setInputFiles([seeThrough]);
  await expect(page.locator('rereaggie-video-choices')).toBeVisible({ timeout: 20_000 });
});

test('a song sounds, and its title and picture are found', async ({ browser, baseURL }) => {
  const { id } = await makeRoom({ juke: 'yes' });
  const context = await localContext(browser, baseURL!);
  const asked: string[] = [];

  listen(context);
  await saying(context, [
    { type: 'points', qty: 40 },
    {
      type: 'playlist',
      playlist: [
        { id: 'abcdefghijk', title: 'Tea for two', channel: 'Quiet Hours', skip: false, playcount: 0 },
      ],
      currentlyPlaying: 'abcdefghijk',
      ext: 'webm',
      timeStarted: Date.now(),
      minPrice: 4,
    },
  ]);
  await context.route('**/api/v1/search**', route =>
    route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: [
        {
          title: 'Second cup',
          videoId: 'lmnopqrstuv',
          lengthSeconds: 200,
          videoThumbnails: [{ quality: 'default', url: '/small.png' }],
        },
      ],
    }),
  );
  await context.route('**/small.png', route =>
    route.fulfill({ contentType: 'image/png', body: testPicture(80, 45) }),
  );

  const page = await context.newPage();

  page.on('request', request => asked.push(request.url()));
  await openHere(page, id, 'Juno');
  await page.getByRole('button', { name: 'Open the jukebox' }).click();
  await expect.poll(() => asked.some(url => url.endsWith('/abcdefghijk.webm'))).toBe(true);
  await page
    .getByRole('textbox', { name: 'YouTube link' })
    .fill('https://www.youtube.com/watch?v=lmnopqrstuv');

  const small = page.getByTestId('pasted-song').locator('img');

  await expect(small).toBeVisible();
  expect(await small.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(80);
});

test('a line is translated, and a solved room is seen again as a video', async ({ browser, baseURL }) => {
  test.setTimeout(180_000);

  const { id } = await makeRoom({}, inPlaceButTheLast);
  const context = await localContext(browser, baseURL!);
  const translators: string[] = [];

  listen(context);
  await saying(context, [
    {
      type: 'chat',
      mid: 77,
      name: 'Vesper',
      color: '#ffb900',
      message: 'Всем привет, кто играет?',
    },
  ]);
  await context.addInitScript(() => {
    // The browser's own translator would leave the two addresses unasked.
    Reflect.deleteProperty(window, 'Translator');
    Reflect.deleteProperty(window, 'LanguageDetector');
    localStorage.setItem('rejiggie-settings', JSON.stringify({ translatesChat: true }));
  });
  await context.route(/^https:\/\/(translate\.googleapis|clients5\.google)\.com\//, route => {
    translators.push(new URL(route.request().url()).host);

    return route.fulfill({ status: 503, headers: { 'access-control-allow-origin': '*' }, body: '' });
  });

  const page = await context.newPage();

  await openHere(page, id, 'Juno');

  await expect(page.getByText('Всем привет')).toBeVisible();
  await expect.poll(() => new Set(translators).size, { timeout: 20_000 }).toBe(2);

  await layLast(page);
  await expect(page.locator('rejiggie-progress')).toContainText('100%');
  await expect(page.getByTestId('end-card')).toHaveCount(1);
  await page.reload();
  await page.locator('rejiggie-roster').waitFor({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Replay' }).click();

  const history = page.getByRole('dialog', { name: 'Replay' });

  await Promise.all([
    page.waitForEvent('download', { timeout: 120_000 }),
    history.getByRole('button', { name: 'Download video' }).click(),
  ]);
});
