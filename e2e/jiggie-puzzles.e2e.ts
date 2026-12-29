import { readFileSync } from 'node:fs';
import { Page, expect, test } from '@playwright/test';
import { PickedFile, video } from './films';
import {
  closeAll,
  drawnThere,
  isLocal,
  localContext,
  makeRoom,
  openHere,
  openThere,
  roomOf,
  testPicture,
} from './jiggie-server';

test.skip(!isLocal, 'Needs a local Reaggie server: set REAGGIE_LOCAL to its origin.');

test.afterEach(({ browser }) => closeAll(browser));

interface MadeSet {
  image: string;
  image2?: string;
  imageWidth: number;
  imageHeight: number;
  sites?: unknown[];
  speed?: number;
  speedReset?: boolean;
  hold?: number;
  autoflip?: { times: number[] };
}

const picture = (name: string, width = 800, height = 450): PickedFile => ({
  name,
  mimeType: 'image/png',
  buffer: testPicture(width, height),
});

async function begin(page: Page, name: string, files: PickedFile[]): Promise<void> {
  await page.goto('./#/#new');
  await page.getByRole('textbox', { name: 'Room name' }).fill(name);
  await page.locator('rejiggie-puzzle-picker input[type=file]').setInputFiles(files);
  await page.getByLabel('Pieces', { exact: true }).fill(`${24 * files.length}`);
  await page.getByLabel('Pieces', { exact: true }).blur();
  await page.getByRole('switch', { name: 'Private' }).check();
}

async function make(page: Page): Promise<MadeSet[]> {
  await page.getByRole('button', { name: 'Create room' }).click();
  await expect(page).toHaveURL(/\/rereaggie\/#\/\w+$/, { timeout: 30_000 });
  await expect.poll(() => roomOf(page), { timeout: 20_000 }).toBeTruthy();

  return (await roomOf(page))!['sets'] as MadeSet[];
}

const film = (page: Page) => page.getByTestId('film');
const tile = (page: Page, at: number) => page.getByTestId('puzzle-tile').nth(at);

async function looks(page: Page): Promise<number> {
  const seen = new Set<string>();
  const board = page.locator('rejiggie-tabletop canvas.j-tabletop');

  for (let at = 0; at < 8; at++) {
    seen.add((await board.screenshot()).toString('base64'));
    await page.waitForTimeout(170);
  }

  return seen.size;
}

test('each puzzle of a new room has its own cut and turn', async ({ browser, baseURL }) => {
  test.setTimeout(120_000);

  const context = await localContext(browser, baseURL!);
  const page = await context.newPage();
  const theirs = await context.newPage();

  await begin(page, 'own cuts', [picture('lake.png'), picture('hill.png', 700, 500)]);
  await page.getByRole('button', { name: 'Picture of puzzle 1: turn it to the right' }).click();
  await page.getByRole('button', { name: 'Open the board studio' }).click();
  await page.getByRole('button', { name: 'Puzzle 2', exact: true }).click();
  await page
    .getByRole('region', { name: 'Piece shape' })
    .getByRole('switch', { name: 'Voronoi pieces' })
    .click();

  const [first, second] = await make(page);

  expect([first.imageWidth, first.imageHeight, !!first.sites]).toEqual([450, 800, false]);
  expect([second.imageWidth, second.imageHeight, !!second.sites]).toEqual([700, 500, true]);

  await openThere(theirs, new URL(page.url()).hash.split('/').pop()!, 'Vesper');
  await drawnThere(theirs);
});

test('pairs flip by their own rules, and one puzzle may have no back', async ({ browser, baseURL }) => {
  test.setTimeout(120_000);

  const page = await (await localContext(browser, baseURL!)).newPage();

  await begin(
    page,
    'own flips',
    [1, 2, 3, 4, 5].map(at => picture(`${at}.png`, 700 + at * 10, 500)),
  );
  await page.getByRole('switch', { name: 'Randomly flip pieces' }).click();
  await tile(page, 1).getByRole('button', { name: 'Front of pair 2', exact: true }).click();
  await page.getByTestId('flipping').getByRole('button', { name: 'Players can too' }).click();
  await page.getByTestId('flip-times').fill('30');

  const sets = await make(page);

  expect(sets.map(set => !!set.image2)).toEqual([true, true, false]);
  expect(sets.map(set => set.autoflip?.times)).toEqual([undefined, [30], undefined]);
});

test('a video is a puzzle that plays on both pages', async ({ browser, baseURL }) => {
  test.setTimeout(120_000);

  const context = await localContext(browser, baseURL!);
  const page = await context.newPage();
  const theirs = await context.newPage();

  await begin(page, 'film', [video('webm')]);
  await expect(film(page)).toBeVisible();

  const [set] = await make(page);

  expect(set.image).toMatch(/\.webm$/);
  await expect.poll(() => looks(page), { timeout: 30_000 }).toBeGreaterThan(1);

  await openThere(theirs, new URL(page.url()).hash.split('/').pop()!, 'Vesper');
  await drawnThere(theirs);
});

test('a video stands still until its puzzle is solved', async ({ browser, baseURL }) => {
  test.setTimeout(120_000);

  const page = await (await localContext(browser, baseURL!)).newPage();

  await begin(page, 'still film', [video('webm')]);
  await film(page).getByRole('switch', { name: 'Paused until solved' }).click();

  const [set] = await make(page);

  expect(set.hold).toBe(0);
  expect(set.speed).toBeUndefined();
  await page.waitForTimeout(3000);
  await expect.poll(() => looks(page), { timeout: 20_000 }).toBe(1);
});

test('a room that is ready after the player went elsewhere leaves them there', async ({
  browser,
  baseURL,
}) => {
  const { id } = await makeRoom();
  const context = await localContext(browser, baseURL!);
  const page = await context.newPage();
  let goOn = () => {};
  const left = new Promise<void>(resolve => (goOn = resolve));

  await context.route('**/api/create-room', async route => {
    await left;
    await route.fallback();
  });
  await begin(page, 'Later', [picture('later.png')]);

  const asked = page.waitForRequest('**/api/create-room');
  const made = page.waitForResponse('**/api/create-room');

  await page.getByRole('button', { name: 'Create room' }).click();
  await asked;
  await page.evaluate(room => location.assign(`#/${room}`), id);
  await page.locator('rejiggie-roster').waitFor();
  await expect.poll(() => roomOf(page), { timeout: 20_000 }).toBeTruthy();
  goOn();
  await made;
  await page.waitForTimeout(500);
  await expect(page).toHaveURL(new RegExp(`/${id}$`));
});

test("a room's pictures come in one file", async ({ browser, baseURL }) => {
  const { id } = await makeRoom({ name: 'lake: day' });
  const page = await (await localContext(browser, baseURL!)).newPage();

  await openHere(page, id, 'Juno');
  await page.getByRole('button', { name: 'Menu', exact: true }).click();

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('menuitem', { name: 'Download the pictures' }).click(),
  ]);

  expect(download.suggestedFilename()).toBe('lake day.zip');

  const zip = readFileSync(await download.path());

  expect(zip.readUInt32LE(0)).toBe(0x04034b50);
  expect(zip.readUInt16LE(zip.length - 12)).toBe(1);
});

test('the handle of a slider moves when only its maximum changes', async ({ browser, baseURL }) => {
  const page = await (await localContext(browser, baseURL!)).newPage();

  await begin(page, 'held', [picture('one.png')]);

  const row = page.getByTestId('held-back');
  const handle = row.getByRole('slider');
  const at = () =>
    row.locator('p-slider').evaluate(slider => {
      const track = slider.getBoundingClientRect();
      const knob = slider.querySelector('.p-slider-handle')!.getBoundingClientRect();

      return (knob.x + knob.width / 2 - track.x) / track.width;
    });

  await handle.focus();
  await handle.press('Home');
  for (let press = 0; press < 6; press++) await handle.press('ArrowRight');
  await expect.poll(at).toBeCloseTo(0.5, 1);

  await page.getByLabel('Pieces', { exact: true }).fill('100');
  await page.getByLabel('Pieces', { exact: true }).blur();
  await expect(handle).toHaveAttribute('aria-valuemax', '50');
  await expect.poll(at).toBeLessThan(0.2);
});
