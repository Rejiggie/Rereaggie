import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { Page, expect, test } from '@playwright/test';
import { counts, drag, pieceAt, placeOf, settled } from './board';
import {
  RoomDebug,
  closeAll,
  drawnThere,
  isLocal,
  joinPieces,
  layLast,
  localContext,
  makeRoom,
  openHere,
  openThere,
  roomOf,
  testPicture,
} from './jiggie-server';

test.skip(!isLocal, 'Needs a local Reaggie server: set REAGGIE_LOCAL to its origin.');

const shots = 'test-results/pictures';

test.beforeAll(() => {
  mkdirSync(shots, { recursive: true });
});

test.afterEach(({ browser }) => closeAll(browser));

type Board = ReturnType<RoomDebug['ng']['getComponent']>['tabletop'] & {
  pieces: { id: string; side?: string }[];
  heldByOthers(): { holder: string; pieces: readonly { id: string }[] }[];
  selectedByOthers(): { holder: string; pieces: readonly { id: string }[] }[];
};

const heldByOthers = (page: Page) =>
  page.evaluate(() => {
    const board = (window as unknown as RoomDebug).ng.getComponent(
      document.querySelector('rejiggie-tabletop')!,
    ).tabletop as Board;

    return board.heldByOthers().flatMap(({ pieces }) => pieces.map(({ id }) => id));
  });

test('large text and bugs cross the board on both pages', async ({ browser, baseURL }) => {
  test.setTimeout(120_000);

  const [texts, bugs] = [await makeRoom({ juke: 'yes' }), await makeRoom({ juke: 'yes' })];
  const [ours, theirs, theirsNext] = await Promise.all(
    [1, 2, 3].map(async () => (await localContext(browser, baseURL!)).newPage()),
  );

  await openHere(ours, texts.id, 'Juno');
  await openThere(theirs, texts.id, 'Vesper');
  await drawnThere(theirs);
  await joinPieces(texts.id, 'Milo', 23, '10.251.2.1', ['/impact TEA IS READY']);
  await expect(ours.locator('rereaggie-board-effects')).toContainText('TEA IS READY');
  await ours.waitForTimeout(2500);
  await Promise.all([
    ours.screenshot({ path: join(shots, 'impact-rejiggie.png') }),
    theirs.screenshot({ path: join(shots, 'impact-reaggie.png') }),
  ]);

  await openHere(ours, bugs.id, 'Juno');
  await openThere(theirsNext, bugs.id, 'Vesper');
  await drawnThere(theirsNext);
  await joinPieces(bugs.id, 'Milo', 23, '10.251.3.1', ['/largebug 2000 1500']);
  await expect
    .poll(async () => {
      const canvas = ours.locator('rejiggie-bugs canvas');

      return (
        !!(await canvas.count()) &&
        (await canvas.evaluate(
          (canvas: HTMLCanvasElement) =>
            !!canvas.width &&
            canvas
              .getContext('2d')!
              .getImageData(0, 0, canvas.width, canvas.height)
              .data.some((value, at) => at % 4 === 3 && value > 0),
        ))
      );
    })
    .toBe(true);
  await ours.waitForTimeout(1500);
  await ours.screenshot({ path: join(shots, 'bugs-rejiggie.png') });
  await theirsNext.screenshot({ path: join(shots, 'bugs-reaggie.png') });
});

test("who comes in sees a carried piece in its holder's hand once it moves", async ({ browser, baseURL }) => {
  test.setTimeout(60_000);

  const { id } = await makeRoom();
  const [first, second] = await Promise.all(
    [1, 2].map(async () => (await localContext(browser, baseURL!)).newPage()),
  );

  await openHere(first, id, 'Juno');
  await settled(first);

  const { x, y } = await pieceAt(first, 'p-1-1');

  await first.mouse.move(x, y);
  await first.mouse.down();
  await first.mouse.move(x + 30, y + 20, { steps: 5 });
  await openHere(second, id, 'Vesper');
  await first.mouse.move(x + 50, y + 30, { steps: 5 });
  await expect.poll(() => heldByOthers(second), { timeout: 20_000 }).toEqual(['p-1-1']);
  await first.mouse.up();
  await expect.poll(() => heldByOthers(second)).toEqual([]);
});

test('undo puts a piece back on both pages, and redo lays it again', async ({ browser, baseURL }) => {
  const { id } = await makeRoom();
  const [juno, vesper] = await Promise.all(
    [1, 2].map(async () => (await localContext(browser, baseURL!)).newPage()),
  );

  await openHere(juno, id, 'Juno');
  await openHere(vesper, id, 'Vesper');
  await settled(juno);

  const from = await placeOf(juno, 'p-1-1');

  await drag(juno, 'p-1-1', 60, 40);

  const to = await placeOf(juno, 'p-1-1');

  expect(to).not.toEqual(from);

  for (const [keys, place] of [
    ['Control+z', from],
    ['Control+Shift+z', to],
  ] as const) {
    await juno.keyboard.press(keys);

    for (const page of [juno, vesper])
      await expect.poll(() => placeOf(page, 'p-1-1'), { timeout: 15_000 }).toEqual(place);
  }
});

test('a join leaves no selection of another behind, and a joined group is picked out whole', async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(60_000);

  const { id } = await makeRoom();
  const juno = await (await localContext(browser, baseURL!)).newPage();
  const tag = juno.locator('rejiggie-tabletop').getByLabel('Vesper', { exact: true });
  const selectedByOthers = () =>
    juno.evaluate(() => {
      const board = (window as unknown as RoomDebug).ng.getComponent(
        document.querySelector('rejiggie-tabletop')!,
      ).tabletop as Board;

      return board.selectedByOthers().flatMap(({ pieces }) => pieces.map(piece => piece.id));
    });

  await openHere(juno, id, 'Juno');
  await settled(juno);

  await joinPieces(id, 'Vesper', 2, '10.251.6.1', [], {
    pieces: [1],
    seen: async () => {
      await expect.poll(selectedByOthers).toEqual(['p-0-1']);
      await expect(tag).toBeVisible();
    },
    joined: async () => {
      await expect.poll(selectedByOthers).toEqual([]);
      await expect(tag).toHaveCount(0);

      await settled(juno);

      const { x, y } = await pieceAt(juno, 'p-0-1');

      await juno.keyboard.down('Shift');
      await juno.mouse.click(x, y);
      await juno.keyboard.up('Shift');
      await expect.poll(async () => (await counts(juno)).selected).toBe(2);
    },
  });
});

test('a solved room plays back, from the first piece to the last', async ({ browser, baseURL }) => {
  test.setTimeout(120_000);

  const { id, secret } = await makeRoom();
  const ours = await (await localContext(browser, baseURL!)).newPage();

  await openHere(ours, id, 'Juno', secret);
  await settled(ours);
  await joinPieces(id, 'Milo', 23, '10.251.5.1');
  await expect(ours.locator('rejiggie-roster')).toContainText(/22/);
  await layLast(ours);
  await expect(ours.locator('rejiggie-progress')).toContainText('100%');
  await ours.waitForTimeout(3000);
  await ours.reload();
  await ours.locator('rejiggie-roster').waitFor({ timeout: 20_000 });
  await ours.getByRole('button', { name: 'Menu', exact: true }).click();
  await ours.getByRole('menuitem', { name: 'Replay' }).click();

  const dialog = ours.getByRole('dialog', { name: 'Replay' });
  const slider = dialog.getByRole('slider');

  await expect(slider).toBeVisible({ timeout: 20_000 });
  expect(Number(await slider.getAttribute('aria-valuemax'))).toBeGreaterThan(22);
  await slider.focus();
  await slider.press('Home');
  await ours.screenshot({ path: join(shots, 'history-1-rejiggie.png') });
  await slider.press('End');
  await ours.screenshot({ path: join(shots, 'history-2-rejiggie.png') });
});

async function fillForm(page: Page, files: { width: number; height: number }[]) {
  await page.goto('./#/#new');
  await page.getByRole('switch', { name: 'Private' }).check();
  await page.locator('rejiggie-puzzle-picker input[type=file]').setInputFiles(
    files.map(({ width, height }, at) => ({
      name: `lake-${at}.png`,
      mimeType: 'image/png',
      buffer: testPicture(width, height),
    })),
  );
}

async function create(page: Page): Promise<string> {
  await page.getByRole('button', { name: 'Create room' }).click();
  await expect(page).toHaveURL(/\/rereaggie\/#\/\w+$/, { timeout: 20_000 });
  await expect(page.locator('rejiggie-roster')).toBeVisible({ timeout: 20_000 });

  return new URL(page.url()).hash.split('/').at(-1)!;
}

test('a room holds pieces back, and starts its edge pieces apart', async ({ browser, baseURL }) => {
  test.setTimeout(90_000);

  const context = await localContext(browser, baseURL!);
  const [ours, theirs] = [await context.newPage(), await context.newPage()];

  await fillForm(ours, [{ width: 800, height: 450 }]);
  await ours.getByLabel('Pieces', { exact: true }).fill('24');
  await ours.getByLabel('Pieces', { exact: true }).blur();
  await ours.getByRole('button', { name: 'Edges', exact: true }).click();
  await ours.getByTestId('held-back').getByRole('slider').focus();
  for (let i = 0; i < 4; i++) await ours.keyboard.press('ArrowRight');
  await ours.screenshot({ path: join(shots, 'form-held-back.png'), fullPage: true });

  const id = await create(ours);

  await openThere(theirs, id, 'Vesper');
  await drawnThere(theirs);
  await ours.screenshot({ path: join(shots, 'held-back-rejiggie.png') });
  await theirs.screenshot({ path: join(shots, 'held-back-reaggie.png') });
});

test('a flipping room with a back of another shape is the same on both pages', async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(90_000);

  const context = await localContext(browser, baseURL!);
  const [ours, theirs] = [await context.newPage(), await context.newPage()];

  await fillForm(ours, [
    { width: 800, height: 450 },
    { width: 450, height: 800 },
  ]);
  await ours.getByRole('switch', { name: 'Randomly flip pieces' }).click();

  const flipping = ours.getByTestId('flipping');

  await flipping.getByRole('switch', { name: "A puzzle's pieces flip together" }).click();
  await expect(flipping.getByRole('button', { name: 'Random', exact: true })).toHaveCount(0);
  await flipping.getByRole('button', { name: 'Back', exact: true }).click();
  await flipping.getByRole('button', { name: 'Black edges' }).click();
  await ours.screenshot({ path: join(shots, 'form-flipping.png'), fullPage: true });

  const id = await create(ours);

  await openThere(theirs, id, 'Vesper');
  await drawnThere(theirs);
  await ours.screenshot({ path: join(shots, 'flipping-rejiggie.png') });
  await theirs.screenshot({ path: join(shots, 'flipping-reaggie.png') });

  expect(JSON.stringify((await roomOf(ours))?.['sets'])).toContain('"linked":true');
});
