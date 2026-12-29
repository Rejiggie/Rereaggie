import { join } from 'node:path';
import { Browser, BrowserContext, Page, expect, test } from '@playwright/test';
import { TabletopLike, counts, pieceAt, settled } from './board';
import {
  addresses,
  closeAll,
  drawnThere,
  isLocal,
  localContext,
  openThere,
  roomOf,
  testPicture,
} from './jiggie-server';

const shots = 'test-results/pictures';

test.skip(!isLocal, 'Needs a local Reaggie server: set REAGGIE_LOCAL to its origin.');

test.afterEach(({ browser }) => closeAll(browser));

type Places = Record<string, [number, number]>;

interface MadeGroup {
  id: number;
  set: number;
  indices: number[];
  x: number;
  y: number;
}

const hiddenAt = 0xdead0000;

const picture = (name: string, width = 800, height = 450) => ({
  name,
  mimeType: 'image/png',
  buffer: testPicture(width, height),
});

function placesOf(page: Page): Promise<Places> {
  return page.evaluate(() => {
    const debug = window as unknown as { ng: { getComponent(el: Element): { tabletop: TabletopLike } } };
    const { pieces } = debug.ng.getComponent(document.querySelector('rejiggie-tabletop')!).tabletop;

    return Object.fromEntries(pieces.map(({ id, x, y }) => [id, [x, y] as [number, number]]));
  });
}

/** A Voronoi piece can bend around its own middle, where a press would miss it. */
function firstInReach(page: Page): Promise<string> {
  return page.evaluate(() => {
    const debug = window as unknown as {
      ng: {
        getComponent(el: Element): { tabletop: TabletopLike & { reachAt(x: number, y: number): string } };
      };
    };
    const { tabletop } = debug.ng.getComponent(document.querySelector('rejiggie-tabletop')!);

    return tabletop.pieces.find(
      ({ x, y, outline }) =>
        tabletop.reachAt(x + (outline.left + outline.right) / 2, y + (outline.top + outline.bottom) / 2) ===
        'piece',
    )!.id;
  });
}

function firstCenterOf(page: Page): Promise<[number, number]> {
  return page.evaluate(() => {
    const debug = window as unknown as {
      ng: { getComponent(el: Element): { points(): [number, number][] } };
    };

    return debug.ng.getComponent(document.querySelector('rejiggie-center-spray')!).points()[0];
  });
}

function strayOf(studio: Places, room: Places): number {
  const ids = Object.keys(studio);
  const spread = (places: Places, axis: 0 | 1) => {
    const all = ids.map(id => places[id][axis]);

    return { least: Math.min(...all), wide: Math.max(...all) - Math.min(...all) };
  };
  const scale = spread(room, 0).wide / spread(studio, 0).wide;

  return Math.max(
    ...([0, 1] as const).flatMap(axis => {
      const [there, here] = [spread(studio, axis), spread(room, axis)];

      return ids.map(id => Math.abs(room[id][axis] - here.least - (studio[id][axis] - there.least) * scale));
    }),
  );
}

async function studioContext(browser: Browser, baseURL: string): Promise<BrowserContext> {
  const context = await localContext(browser, baseURL);

  await context.setExtraHTTPHeaders({ 'x-forwarded-for': addresses.get(context)!, 'x-asnum': '64512' });

  return context;
}

async function form(browser: Browser, baseURL: string, files = [picture('lake.png')], pieces = 24) {
  const context = await studioContext(browser, baseURL);
  const page = await context.newPage();

  await page.goto('./#/#new');
  await page.locator('rejiggie-puzzle-picker input[type=file]').setInputFiles(files);
  await page.getByLabel('Pieces', { exact: true }).fill(`${pieces}`);
  await page.getByLabel('Pieces', { exact: true }).blur();
  await page.getByRole('switch', { name: 'Private' }).check();

  return { context, page };
}

async function openStudio(page: Page) {
  await page.getByRole('button', { name: 'Open the board studio' }).click();
  await expect(page).toHaveURL(/#\/new\/studio$/);
  await expect(page.locator('rejiggie-tabletop canvas.j-tabletop')).toBeVisible();
  await settled(page);
}

async function drag(page: Page, id: string, x: number, y: number) {
  const piece = await pieceAt(page, id);

  await page.mouse.move(piece.x, piece.y);
  await page.mouse.down();
  await page.mouse.move(piece.x + x, piece.y + y, { steps: 10 });
  await page.mouse.up();
  await settled(page);
}

async function create(page: Page): Promise<string> {
  await page.getByRole('button', { name: 'Create room' }).click();
  await expect(page).toHaveURL(/\/rereaggie\/#\/(solo~)?\w+$/, { timeout: 30_000 });
  await expect.poll(() => roomOf(page).catch(() => undefined), { timeout: 20_000 }).toBeTruthy();
  await settled(page);

  return new URL(page.url()).hash.split('/').pop()!;
}

function groupsOf(page: Page): Promise<MadeGroup[]> {
  return page.evaluate(() => {
    const debug = window as unknown as {
      ng: { getComponent(el: Element): { reaggie: { replica: { groups(): MadeGroup[] } } } };
    };

    return debug.ng.getComponent(document.querySelector('ng-component')!).reaggie.replica.groups();
  });
}

for (const [kind, isVoronoi] of [
  ['square', false],
  ['Voronoi', true],
] as const)
  test(`puzzles of ${kind} pieces lie in the room as in the studio, for everybody`, async ({
    browser,
    baseURL,
  }) => {
    test.setTimeout(150_000);

    const files = [picture('lake.png'), picture('hill.png', 500, 700)];
    const { context, page } = await form(browser, baseURL!, files, 48);
    const [other, theirs] = [await context.newPage(), await context.newPage()];

    if (isVoronoi) await page.getByRole('switch', { name: 'Voronoi pieces' }).click();
    await openStudio(page);

    const first = await firstInReach(page);
    const before = await placesOf(page);

    await drag(page, first, 90, -70);

    const studio = await placesOf(page);

    expect(studio[first]).not.toEqual(before[first]);
    await page.screenshot({ path: join(shots, `studio-${kind}.png`) });

    const id = await create(page);

    expect(strayOf(studio, await placesOf(page))).toBeLessThan(1);
    await page.screenshot({ path: join(shots, `studio-room-${kind}.png`) });

    await other.goto(`./#/${id}`);
    await expect.poll(() => counts(other).catch(() => undefined), { timeout: 20_000 }).toBeTruthy();
    await settled(other);
    expect(strayOf(studio, await placesOf(other))).toBeLessThan(1);

    await openThere(theirs, id, 'Vesper');
    await drawnThere(theirs);
    await theirs.screenshot({ path: join(shots, `studio-there-${kind}.png`) });
  });

for (const isJoined of [true, false])
  test(`a part of a script waits for one that ${isJoined ? 'is joined from the start, so it lies there at once' : 'has to be joined first'}`, async ({
    browser,
    baseURL,
  }) => {
    test.setTimeout(150_000);

    const { context, page } = await form(browser, baseURL!);
    const theirs = await context.newPage();

    await openStudio(page);
    await page.getByRole('button', { name: 'Edges', exact: true }).click();
    await page.getByRole('button', { name: 'Script', exact: true }).first().click();

    const code = page.getByTestId('studio-code');
    const shot = isJoined ? 'studio-script' : 'studio-script-waits';

    await code.getByRole('combobox', { name: 'Appears' }).click();
    await page.getByRole('option').nth(1).click();
    await code.getByRole('button', { name: 'Edge pieces' }).click();
    if (isJoined) await code.getByRole('switch', { name: 'Already solved' }).click();
    await settled(page);
    await page.screenshot({ path: join(shots, `${shot}.png`) });

    const asked = page.waitForRequest('**/api/create-room');
    const id = await create(page);
    const groups = await groupsOf(page);
    const waiting = groups.filter(({ x }) => x >= hiddenAt);

    expect((await asked).postData() ?? '').toContain('"hiddenUntil"');
    expect(groups.map(({ indices }) => indices.length).filter(count => count > 1)).toEqual(
      isJoined ? [16] : [],
    );
    expect(waiting).toHaveLength(isJoined ? 0 : 8);
    await openThere(theirs, id, 'Vesper');
    await drawnThere(theirs);
    await theirs.screenshot({ path: join(shots, `${shot}-there.png`) });
  });

test('centers erased by hand and painted parts reach the room', async ({ browser, baseURL }) => {
  test.setTimeout(150_000);

  const { page } = await form(browser, baseURL!);

  await page.getByRole('switch', { name: 'Voronoi pieces' }).click();
  await openStudio(page);

  const centers = page.locator('rejiggie-script-centers');
  const whole = Object.keys(await placesOf(page)).length;

  await centers.getByRole('combobox').click();
  await page.getByRole('option', { name: 'By hand' }).click();
  await centers.getByText('Erase').click();

  const spray = centers.getByTestId('center-spray');
  const [across, down] = await firstCenterOf(page);
  const { width, height } = (await spray.boundingBox())!;

  await spray.click({ position: { x: across * width, y: down * height } });
  await expect.poll(async () => Object.keys(await placesOf(page)).length).toBeLessThan(whole);
  await settled(page);

  await page.getByRole('button', { name: 'Script', exact: true }).first().click();

  const code = page.getByTestId('studio-code');

  const unpainted = await placesOf(page);

  await code.getByRole('button', { name: 'Add a part' }).click();
  await code.getByTestId('script-paint').click();
  await expect.poll(() => placesOf(page)).not.toEqual(unpainted);
  await settled(page);

  const studio = await placesOf(page);
  const asked = page.waitForRequest('**/api/create-room');

  await create(page);
  expect((await asked).postData() ?? '').toContain('"Bag 1"');
  expect(Object.keys(await placesOf(page))).toHaveLength(Object.keys(studio).length);
  expect(strayOf(studio, await placesOf(page))).toBeLessThan(1);
});

test('a room for one player lies as in the studio too', async ({ browser, baseURL }) => {
  const { page } = await form(browser, baseURL!);

  await page.getByRole('switch', { name: 'Play alone' }).click();
  await openStudio(page);

  const first = await firstInReach(page);

  await drag(page, first, 60, 60);

  const studio = await placesOf(page);

  expect(await create(page)).toMatch(/^solo~/);
  expect(strayOf(studio, await placesOf(page))).toBeLessThan(1);
});

test('without a picture nothing acts as if there were one', async ({ browser, baseURL }) => {
  const page = await (await studioContext(browser, baseURL!)).newPage();

  await page.goto('./#/new/studio');
  await expect(page).toHaveURL(/#new$/);

  const makeIt = page.getByRole('button', { name: 'Create room' });

  await expect(page.getByTestId('puzzle-tile')).toHaveCount(0);
  await expect(page.getByTestId('piece-example')).toContainText('An example.');
  await expect(page.locator('rereaggie-new-jiggie-room')).not.toContainText('3000');
  await expect(makeIt).toHaveAccessibleDescription('Add a picture first.');

  await openStudio(page);
  expect((await counts(page)).pieces).toBe(0);
  await expect(makeIt).toHaveAccessibleDescription('Add a picture first.');

  const code = page.getByTestId('studio-code');

  await page.getByRole('button', { name: 'Script', exact: true }).first().click();
  await expect(code.getByRole('textbox', { name: 'Script', exact: true })).toHaveValue(/function spread/);
  await expect(code.getByRole('button', { name: 'Add a part' })).toBeVisible();
  await code.getByRole('button', { name: 'Close the code' }).click();

  await page.getByLabel('Pictures to add').setInputFiles([picture('lake.png')]);
  await expect.poll(async () => (await counts(page)).pieces).toBeGreaterThan(20);
  await expect(makeIt).toBeEnabled();

  await page.getByRole('button', { name: 'Back to the form' }).click();
  await expect(page.getByTestId('puzzle-tile')).toHaveCount(1);
  await expect(page.getByTestId('puzzle-tile')).toContainText('800 × 450');
});

test('the word that colors a name leaves the field, and goes along behind the name', async ({
  browser,
  baseURL,
}) => {
  const context = await studioContext(browser, baseURL!);
  const word = '?VIOLET';

  await context.addInitScript(asked => {
    const digest = crypto.subtle.digest.bind(crypto.subtle);
    const known = 'cc319d22460c10bc27ab597635b67e386abe0bc5';

    crypto.subtle.digest = (algorithm, data) =>
      new TextDecoder().decode(data) === asked
        ? Promise.resolve(Uint8Array.from(known.match(/../g)!, pair => parseInt(pair, 16)).buffer)
        : digest(algorithm, data);
  }, word);

  const page = await context.newPage();
  const name = page.getByLabel('Room name');

  await page.goto('./#/#new');
  await page.locator('rejiggie-puzzle-picker input[type=file]').setInputFiles([picture('lake.png')]);
  await name.pressSequentially(`Lake${word}`);
  await expect(name).toHaveValue('Lake');
  await expect(name).toHaveClass(/j-rainbow/);

  const asked = page.waitForRequest('**/api/create-room');

  await page.route('**/api/create-room', route => route.fulfill({ status: 500, json: {} }));
  await page.getByRole('button', { name: 'Create room' }).click();
  expect((await asked).postData() ?? '').toContain(`Lake${word}`);

  await name.fill('');
  await expect(name).not.toHaveClass(/j-rainbow/);
});

test('no more pieces than a room can have, whatever is typed, irregular ones too', async ({
  browser,
  baseURL,
}) => {
  test.slow();

  const page = await (await studioContext(browser, baseURL!)).newPage();
  const workers: string[] = [];

  page.on('worker', worker => workers.push(worker.url()));
  await page.goto('./#/#new');
  await page
    .locator('rejiggie-puzzle-picker input[type=file]')
    .setInputFiles([picture('lake.png', 1920, 1080)]);

  const total = page.getByLabel('Pieces', { exact: true });
  const count = page.getByTestId('piece-example').getByTestId('readout');
  const makeIt = page.getByRole('button', { name: 'Create room' });

  await total.selectText();
  await total.pressSequentially('700000');
  await expect(total).toHaveValue('65535');
  await total.press('Tab');
  await expect(total).toHaveValue('65535');
  await expect(count).toHaveText(/^\s*65\d{3} pieces\s*$/);
  expect(Number.parseInt(await count.innerText(), 10)).toBeLessThanOrEqual(65535);
  await expect(makeIt).toBeEnabled();

  await page.getByRole('switch', { name: 'Voronoi pieces' }).click();

  await expect.poll(() => workers.filter(url => /worker-[^/]*\.js$/.test(url)).length).toBeGreaterThan(0);
  await expect
    .poll(async () => Number.parseInt(await count.innerText(), 10), { timeout: 60_000 })
    .not.toBe(65535);
  expect(Number.parseInt(await count.innerText(), 10)).toBeLessThanOrEqual(65535);
  expect(Number.parseInt(await count.innerText(), 10)).toBeGreaterThan(64879);
  await expect(total).toHaveValue('65535');
  await expect(makeIt).toBeEnabled();
});
