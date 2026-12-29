import { mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Page, expect, test } from '@playwright/test';
import {
  RoomDebug,
  closeAll,
  drawNote,
  isLocal,
  joinPieces,
  localContext,
  makeRoom,
  openHere,
  openTools,
  roomOf,
  say,
  testPicture,
  tools,
} from './jiggie-server';
import { counts, pieceAt, placeOf, settled } from './board';

test.skip(!isLocal, 'Needs a local Reaggie server: set REAGGIE_LOCAL to its origin.');

const shots = 'test-results/pictures';

test.beforeAll(() => {
  mkdirSync(shots, { recursive: true });
});

test.afterEach(({ browser }) => closeAll(browser));

const viewOf = (page: Page) =>
  page.evaluate(() => {
    const { ng } = window as unknown as RoomDebug;
    const { boardSize, surface } = ng.getComponent(document.querySelector('rejiggie-tabletop')!)
      .tabletop as unknown as {
      boardSize: { left?: number; top?: number; width: number; height: number };
      surface: { view: { x: number; y: number; scale: number } };
    };
    const { x, y, scale } = surface.view;
    const left = ((boardSize.left ?? 0) + x) * scale;
    const top = ((boardSize.top ?? 0) + y) * scale;

    return {
      scale,
      left,
      top,
      right: innerWidth - left - boardSize.width * scale,
      bottom: innerHeight - top - boardSize.height * scale,
    };
  });

async function addPicture(page: Page) {
  await page
    .locator('rejiggie-puzzle-picker input[type=file]')
    .setInputFiles({ name: 'lake.png', mimeType: 'image/png', buffer: testPicture() });
  await page.getByLabel('Pieces', { exact: true }).fill('24');
  await page.getByLabel('Pieces', { exact: true }).blur();
  await page.getByRole('switch', { name: 'Private' }).check();
}

const notes = (page: Page) => page.getByTestId('board-note');

test('keys move the view to a corner of the board and back to all of it', async ({ browser, baseURL }) => {
  const { id } = await makeRoom();
  const page = await (await localContext(browser, baseURL!)).newPage();

  await openHere(page, id, 'Juno');
  await settled(page);

  const whole = await viewOf(page);

  await page.keyboard.press('+');
  await page.keyboard.press('+');
  await expect.poll(async () => (await viewOf(page)).scale / whole.scale).toBeCloseTo(1.44, 2);

  await page.keyboard.press('Shift+Q');
  await expect.poll(async () => (await viewOf(page)).left).toBeGreaterThan(0);

  const corner = await viewOf(page);

  expect(corner.top).toBeGreaterThan(0);

  await page.keyboard.press('Shift+C');
  await expect.poll(async () => (await viewOf(page)).right).toBeGreaterThan(0);
  expect((await viewOf(page)).bottom).toBeGreaterThan(0);

  await page.keyboard.press('Home');
  await expect.poll(async () => (await viewOf(page)).scale).toBeLessThan(corner.scale);
});

test('a note is drawn, changed, resized and deleted like any area, by who may', async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(90_000);

  const { id, secret } = await makeRoom();
  const [ours, other] = await Promise.all(
    [1, 2].map(async () => (await localContext(browser, baseURL!)).newPage()),
  );

  await openHere(ours, id, 'Juno', secret);
  await openHere(other, id, 'Vesper');

  await drawNote(ours, 'edges here');
  await expect(notes(other)).toHaveText(['edges here']);

  const change = ours.locator('button[data-testid="board-note"]');

  await change.click();
  await ours.getByRole('textbox', { name: 'Note', exact: true }).fill('blue sky');
  await ours.screenshot({ path: join(shots, 'note-window.png') });
  await ours.keyboard.press('Escape');
  await expect(notes(other)).toHaveText(['blue sky']);
  await expect(notes(other)).toHaveCount(1);
  await expect(ours.locator('.p-popover')).toHaveCount(0);

  const area = other.locator('[data-area]');
  const before = (await area.boundingBox())!;

  await expect(ours.locator('[data-area] [data-handle]')).toHaveCount(0);
  await change.click();
  await ours.getByRole('button', { name: 'Resize', exact: true }).click();

  const grip = (await ours.locator('[data-area] [data-handle="se"]').boundingBox())!;

  await ours.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await ours.mouse.down();
  await ours.mouse.move(grip.x + 90, grip.y + 60, { steps: 6 });
  await ours.mouse.up();
  await expect
    .poll(async () => (await area.last().boundingBox())?.width ?? 0)
    .toBeGreaterThan(before.width + 40);
  await expect(notes(other)).toHaveCount(1);
  await expect(ours.locator('rejiggie-chat')).not.toContainText('deleted');
  await ours.keyboard.press('Escape');
  await expect(ours.locator('.p-popover')).toHaveCount(0);

  await expect(other.locator('button[data-testid="board-note"]')).toHaveCount(0);
  await other.getByRole('button', { name: 'Actions', exact: true }).click();
  await other.getByRole('button', { name: 'Add an area' }).click({ force: true });
  await expect(other.locator('.j-note')).toContainText('with this right can do it');

  await change.click();
  await ours.getByRole('button', { name: 'Delete area' }).click();
  await expect(notes(other)).toHaveCount(0);

  await drawNote(ours, '', { x: 300, y: 200 }, { x: 460, y: 320 });
  await expect(area).toHaveCount(1);
  await expect(notes(other)).toHaveCount(0);
  await change.click();
  await ours.getByRole('button', { name: 'Area color' }).click();
  await ours.getByRole('button', { name: '#46baff' }).click();
  await expect(area.last()).toHaveCSS('border-top-color', 'rgb(70, 186, 255)');
  await expect(notes(other)).toHaveCount(0);
});

test('loose pieces go back to where they started, also after the table was made smaller', async ({
  browser,
  baseURL,
}) => {
  const { id, secret } = await makeRoom();
  const [ours, other] = await Promise.all(
    [1, 2].map(async () => (await localContext(browser, baseURL!)).newPage()),
  );

  await openHere(ours, id, 'Juno', secret);
  await openHere(other, id, 'Vesper');
  await settled(ours);

  const size = async (page: Page) => {
    const { boardWidth, boardHeight } = (await roomOf(page))!;

    return [boardWidth, boardHeight].map(Number);
  };
  const places = (page: Page) =>
    Promise.all(['p-0-0', 'p-0-5', 'p-3-0', 'p-3-5'].map(at => placeOf(page, at)));
  const [width, height] = await size(ours);
  const began = await places(ours);

  await say(ours, `/grow -${Math.round(width / 2)} -${Math.round(height / 2)}`);
  await expect.poll(async () => (await size(ours))[0]).toBeLessThan(width * 0.6);
  await expect.poll(() => places(other)).not.toEqual(began);

  await openTools(ours);
  await tools(ours).getByRole('button', { name: 'Put loose pieces back where they started' }).click();

  for (const page of [ours, other]) {
    await expect.poll(async () => Math.abs((await size(page))[0] - width)).toBeLessThan(2);
    await expect.poll(() => places(page)).toEqual(began);
  }
});

test('who holds a piece can stay off the board', async ({ browser, baseURL }) => {
  const { id } = await makeRoom();
  const [ours, other] = await Promise.all(
    [1, 2].map(async () => (await localContext(browser, baseURL!)).newPage()),
  );

  await openHere(ours, id, 'Juno');
  await openHere(other, id, 'Vesper');
  await settled(other);

  const piece = await pieceAt(other, 'p-1-1');
  const tag = ours.locator('rejiggie-tabletop').getByLabel('Vesper', { exact: true });

  await other.mouse.move(piece.x, piece.y);
  await other.mouse.down();
  await other.mouse.move(piece.x + 40, piece.y + 30, { steps: 4 });
  await expect(tag).toBeVisible();

  await ours.getByRole('button', { name: 'Menu', exact: true }).click();
  await ours.getByRole('menuitem', { name: 'User settings', exact: true }).click();
  await ours.getByRole('switch', { name: 'Show who holds a piece' }).click();
  await expect(tag).toHaveCount(0);
  await other.mouse.up();
});

test('a room can be made to rot, and only then its pieces do', async ({ browser, baseURL }) => {
  const page = await (await localContext(browser, baseURL!)).newPage();

  await page.goto('./#/#new');
  await addPicture(page);
  await page.getByRole('switch', { name: 'Pieces fade', exact: true }).click();
  await page.getByRole('button', { name: 'Create room' }).click();
  await expect.poll(() => roomOf(page).catch(() => undefined), { timeout: 20_000 }).toBeTruthy();
  expect((await roomOf(page))?.['ext']).toMatchObject({ rotting: true });
});

test('a room for one is played without a server, kept, and taken along as a file', async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(120_000);

  const page = await (await localContext(browser, baseURL!)).newPage();
  const asked: string[] = [];

  page.on('request', request => {
    if (request.method() === 'POST') asked.push(request.url());
  });
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname.includes('ws')) asked.push(socket.url());
  });

  await page.goto('./#/#new');
  await addPicture(page);
  await page.getByRole('switch', { name: 'Play alone' }).click();
  await page.screenshot({ path: join(shots, 'solo-form.png') });
  await page.getByRole('button', { name: 'Create room' }).click();
  await expect(page).toHaveURL(/\/rereaggie\/#\/solo~/);
  await expect.poll(() => roomOf(page).catch(() => undefined), { timeout: 20_000 }).toBeTruthy();
  await settled(page);
  await page.screenshot({ path: join(shots, 'solo-room.png') });

  const placeOf = async () => {
    const { boardX, boardY } = await pieceAt(page, 'p-0-0');

    return [Math.round(boardX), Math.round(boardY)];
  };
  const piece = await pieceAt(page, 'p-0-0');
  const before = await placeOf();

  await page.mouse.move(piece.x, piece.y);
  await page.mouse.down();
  await page.mouse.move(piece.x + 60, piece.y + 40, { steps: 6 });
  await page.waitForTimeout(250);
  await page.mouse.up();
  await expect.poll(placeOf).not.toEqual(before);
  await drawNote(page, 'mine');
  await page.waitForTimeout(1500);

  const moved = await placeOf();

  await page.reload();
  await expect.poll(() => roomOf(page).catch(() => undefined), { timeout: 20_000 }).toBeTruthy();
  await settled(page);
  expect(await placeOf()).toEqual(moved);
  await expect(notes(page)).toHaveText(['mine']);

  await page.goto('./#/puzzles');

  const rooms = page.getByTestId('my-puzzle');

  await expect(rooms).toHaveCount(1);
  await page.screenshot({ path: join(shots, 'my-puzzles.png') });

  const saving = page.waitForEvent('download');

  await rooms.getByRole('button', { name: 'Save as a file' }).click();

  const file = await (await saving).path();

  await rooms.getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(rooms).toHaveCount(0);

  await page.getByLabel('A puzzle from a file').setInputFiles({
    name: 'lake.rejiggie',
    mimeType: 'application/octet-stream',
    buffer: await readFile(file),
  });
  await expect(rooms).toHaveCount(1);
  await rooms.getByRole('link').click();
  await expect.poll(() => roomOf(page).catch(() => undefined), { timeout: 20_000 }).toBeTruthy();
  await settled(page);
  expect(await placeOf()).toEqual(moved);
  expect(asked).toEqual([]);
});

test('a room for one leaves out what it has no use for, and shows it while arranging', async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(120_000);

  const page = await (await localContext(browser, baseURL!)).newPage();
  const panel = (id: string) => page.locator(`rejiggie-panel[panel="${id}"]`);
  const overlay = (id: string, name: string) => panel(id).getByRole('group', { name, exact: true });
  const off = ['chat', 'players', 'jukebox', 'helper', 'whispers'];
  const stored = () => page.evaluate(() => localStorage.getItem('rejiggie-layout')!);
  const storedPlace = async (id: string) => {
    const { current, modes } = JSON.parse(await stored()) as {
      current: number;
      modes: { bands: Record<string, { panels: Record<string, { width: number }> }> }[];
    };

    return Object.values(modes[current].bands)[0].panels[id];
  };
  const arrange = async () => {
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await page.getByRole('menuitem', { name: 'User settings' }).click();
    await page.getByRole('button', { name: 'Arrange panels' }).click();
    await expect(overlay('jukebox', 'Jukebox')).toBeVisible();
  };
  const done = async () => {
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(panel('jukebox')).toBeHidden();
  };

  await page.goto('./#/#new');
  await addPicture(page);
  await page.getByRole('switch', { name: 'Play alone' }).click();
  await page.getByRole('button', { name: 'Create room' }).click();
  await expect.poll(() => roomOf(page).catch(() => undefined), { timeout: 20_000 }).toBeTruthy();
  await settled(page);

  for (const id of ['bingo', ...off]) await expect(panel(id)).toBeHidden();

  await page.getByRole('button', { name: 'Actions', exact: true }).click();
  await page.getByRole('dialog', { name: 'Actions' }).getByRole('button', { name: 'Bingo' }).click();
  await expect(page.getByRole('dialog', { name: 'Bingo' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: 'User settings' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Room settings' })).toHaveCount(0);
  await expect(page.getByRole('menuitem', { name: 'Report this room' })).toHaveCount(0);
  await expect(page.getByText(/only in this browser/i)).toHaveCount(0);
  await page.keyboard.press('Escape');
  await arrange();

  for (const [id, name] of [
    ['jukebox', 'Jukebox'],
    ['chat', 'Chat'],
  ]) {
    await expect(overlay(id, name)).toContainText(name);
    expect((await overlay(id, name).boundingBox())!.width).toBeGreaterThan(40);
  }

  await overlay('jukebox', 'Jukebox').hover({ position: { x: 20, y: 20 } });
  await expect(page.getByRole('tooltip')).toContainText('Not available when you play alone.');

  const jukebox = (await overlay('jukebox', 'Jukebox').boundingBox())!;
  const chat = (await overlay('chat', 'Chat').boundingBox())!;

  expect(chat.height).toBeGreaterThan(40);

  const handle = (await overlay('jukebox', 'Jukebox').locator('[data-handle="right"]').boundingBox())!;
  const [x, y] = [handle.x + handle.width / 2, handle.y + handle.height / 2];

  await page.keyboard.down('Alt');
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 60, y, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up('Alt');
  await done();

  expect(Math.abs((await storedPlace('jukebox')).width - jukebox.width - 60)).toBeLessThanOrEqual(2);

  const before = await stored();

  await arrange();
  expect(await overlay('chat', 'Chat').boundingBox()).toEqual(chat);
  await done();
  expect(await stored()).toBe(before);
});

test('a room for one shows Normal where Social was chosen, and keeps the choice', async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(120_000);

  const page = await (await localContext(browser, baseURL!)).newPage();
  const board = page.locator('rejiggie-tabletop');
  const toolbar = page.getByRole('toolbar', { name: 'Arrange panels' });
  const mode = (name: string) => toolbar.getByRole('button', { name, exact: true });

  await page.goto('./#/#new');
  await addPicture(page);
  await page.getByRole('switch', { name: 'Play alone' }).click();
  await page.getByRole('button', { name: 'Create room' }).click();
  await expect.poll(() => roomOf(page).catch(() => undefined), { timeout: 20_000 }).toBeTruthy();
  await settled(page);

  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByRole('menuitem', { name: 'User settings' }).click();
  await page.getByRole('button', { name: 'Arrange panels' }).click();

  for (const name of ['Normal', 'Social', 'Gamer']) await expect(mode(name)).toBeVisible();

  await mode('Social').click();
  await expect(board).toHaveCSS('visibility', 'hidden');
  await toolbar.getByRole('button', { name: 'Done' }).click();
  await expect(board).toHaveCSS('visibility', 'visible');

  const chosen = await page.evaluate(
    () => (JSON.parse(localStorage.getItem('rejiggie-layout')!) as { current: number }).current,
  );

  expect(chosen).toBe(1);
});

test('a room is cloned from its menu into the form of a new tab', async ({ browser, baseURL }) => {
  test.setTimeout(120_000);

  const context = await localContext(browser, baseURL!);
  let page = await context.newPage();
  const tiles = () => page.getByTestId('puzzle-tile');
  const pieces = page.getByLabel('Pieces', { exact: true });
  const grids = () =>
    tiles()
      .getByText(/\d+ × \d+ · /)
      .allTextContents();
  const rules = () =>
    ['Randomly rotate pieces', 'No locking pieces'].map(name =>
      page.getByRole('switch', { name, exact: true }),
    );
  const make = async () => {
    await page.getByRole('button', { name: 'Create room' }).click();
    await expect(page).toHaveURL(/\/rereaggie\/#\/\w+$/, { timeout: 30_000 });
    await expect.poll(() => roomOf(page), { timeout: 20_000 }).toBeTruthy();

    const sets = (await roomOf(page))!['sets'] as { rows: number; cols: number }[];

    return sets.map(({ rows, cols }) => [rows, cols]);
  };
  const clone = async () => {
    await page.getByRole('button', { name: 'Menu', exact: true }).click();

    return page.getByRole('menuitem', { name: 'Clone room' });
  };

  await page.goto('./#/#new');
  await page.getByRole('textbox', { name: 'Room name' }).fill('boats');
  await page.locator('rejiggie-puzzle-picker input[type=file]').setInputFiles([
    { name: 'lake.png', mimeType: 'image/png', buffer: testPicture() },
    { name: 'hill.png', mimeType: 'image/png', buffer: testPicture(700, 500) },
  ]);
  await expect(tiles()).toHaveCount(2);

  const suggested = await grids();

  await pieces.fill('40');
  await pieces.blur();
  await expect.poll(grids).not.toEqual(suggested);
  for (const rule of rules()) await rule.click();
  await page.getByRole('switch', { name: 'Private' }).check();

  const chosen = await grids();
  const made = await make();
  const first = page.url();

  const [tab] = await Promise.all([context.waitForEvent('page'), clone().then(row => row.click())]);

  expect(page.url()).toBe(first);
  page = tab;
  await expect(tiles()).toHaveCount(2);
  await expect.poll(grids).toEqual(chosen);
  await expect(page.getByRole('textbox', { name: 'Room name' })).toHaveValue('boats');
  await expect(page.getByRole('switch', { name: 'Private' })).toBeChecked();
  for (const rule of rules()) await expect(rule).toBeChecked();

  expect(await make()).toEqual(made);
  expect(page.url()).not.toBe(first);

  const { id } = await makeRoom({ preview: 'hide' });

  await openHere(page, id, 'Juno');
  await settled(page);
  await expect(await clone()).toBeDisabled();
});

test('the link to a room leads to the page it is copied from', async ({ browser, baseURL, browserName }) => {
  test.skip(browserName !== 'chromium', 'only Chromium lets a test read the clipboard');

  const { id } = await makeRoom();
  const context = await localContext(browser, baseURL!);
  const page = await context.newPage();

  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openHere(page, id, 'Juno');
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Copy room link' }).click();
  await expect(page.locator('.j-note')).toHaveText('Link copied');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(new URL(`#/${id}`, page.url()).href);
});

const turnOf = (page: Page, piece: string) =>
  page.evaluate(id => {
    const { ng } = window as unknown as RoomDebug;
    const { pieces } = ng.getComponent(document.querySelector('rejiggie-tabletop')!).tabletop as unknown as {
      pieces: { id: string; turn: number }[];
    };

    return pieces.find(at => at.id === id)?.turn;
  }, piece);

test('a click on a piece turns it to the left for everybody, and moves the view with W A S D', async ({
  browser,
  baseURL,
}) => {
  const { id } = await makeRoom({ rotation: 'yes' });
  const [ours, other] = await Promise.all(
    [1, 2].map(async () => (await localContext(browser, baseURL!)).newPage()),
  );

  await openHere(ours, id, 'Juno');
  await openHere(other, id, 'Vesper');
  await settled(ours);

  const piece = await pieceAt(ours, 'p-1-1');
  const before = (await turnOf(ours, 'p-1-1'))!;

  await ours.mouse.click(piece.x, piece.y);
  await expect.poll(() => turnOf(ours, 'p-1-1')).toBe((before + 3) % 4);
  await expect.poll(() => turnOf(other, 'p-1-1')).toBe((before + 3) % 4);

  const { left } = await viewOf(ours);

  await ours.keyboard.down('d');
  await expect.poll(async () => (await viewOf(ours)).left).toBeLessThan(left - 100);
  await ours.keyboard.up('d');
});

const clickWith = async (page: Page, key: string, { x, y }: { x: number; y: number }) => {
  await page.keyboard.down(key);
  await page.mouse.click(x, y);
  await page.keyboard.up(key);
};

test('pieces are locked where they are carried to, and not while another player has them', async ({
  browser,
  baseURL,
}) => {
  const { id } = await makeRoom();
  const [ours, other] = await Promise.all(
    [1, 2].map(async () => (await localContext(browser, baseURL!)).newPage()),
  );

  await openHere(ours, id, 'Juno');
  await openHere(other, id, 'Vesper');
  await settled(ours);

  const { x, y } = await pieceAt(ours, 'p-1-1');
  const from = await placeOf(ours, 'p-1-1');

  await clickWith(ours, 'Shift', { x, y });
  await ours.mouse.down();
  await ours.mouse.move(x + 90, y + 60, { steps: 5 });
  await expect.poll(() => placeOf(other, 'p-1-1')).not.toEqual(from);
  await ours.keyboard.press('l');
  await ours.mouse.move(x + 150, y + 20, { steps: 3 });
  await ours.mouse.up();
  await ours.keyboard.press('Escape');
  await settled(ours);
  await expect.poll(async () => (await counts(other)).locked).toBe(1);

  const there = await placeOf(ours, 'p-1-1');

  expect(there).not.toEqual(from);
  await expect.poll(() => placeOf(other, 'p-1-1')).toEqual(there);

  await clickWith(other, 'Shift', await pieceAt(other, 'p-0-3'));
  await expect.poll(async () => (await counts(other)).selected).toBe(1);
  await ours.waitForTimeout(500);
  await clickWith(ours, 'Control', await pieceAt(ours, 'p-0-3'));
  await ours.waitForTimeout(500);
  expect((await counts(ours)).locked).toBe(1);
  expect((await counts(other)).locked).toBe(1);
});

test('what another player clicks into a locked piece is locked along, without a tag', async ({
  browser,
  baseURL,
}) => {
  const { id } = await makeRoom();
  const ours = await (await localContext(browser, baseURL!)).newPage();
  const tags = ours.locator('rejiggie-tabletop [data-kind]');
  const isLocked = (piece: string) =>
    ours.evaluate(
      id =>
        (
          (window as unknown as RoomDebug).ng.getComponent(document.querySelector('rejiggie-tabletop')!)
            .tabletop as unknown as { isLocked(id: string): boolean }
        ).isLocked(id),
      piece,
    );

  await openHere(ours, id, 'Juno');
  await settled(ours);
  await clickWith(ours, 'Control', await pieceAt(ours, 'p-0-0'));
  await expect(tags).toHaveCount(1);
  await expect(tags).toHaveCount(0);

  const shown = await ours.evaluateHandle(() => {
    const labels: (string | null)[] = [];

    new MutationObserver(changes => {
      for (const node of changes.flatMap(({ addedNodes }) => [...addedNodes]))
        if (node instanceof HTMLElement && node.dataset['kind']) labels.push(node.ariaLabel);
    }).observe(document.querySelector('rejiggie-tabletop')!, { childList: true, subtree: true });

    return labels;
  });

  await joinPieces(id, 'Vesper', 4, '10.251.8.1');
  await expect.poll(() => isLocked('p-0-3')).toBe(true);
  expect(await shown.jsonValue()).toEqual([]);
});

test('the form for a new room comes back as it was left, without the name', async ({ browser, baseURL }) => {
  const page = await (await localContext(browser, baseURL!)).newPage();
  const rot = page.getByRole('switch', { name: 'Pieces fade', exact: true });
  const count = page.getByLabel('Pieces', { exact: true });
  const name = page.getByLabel('Room name');

  await page.goto('./#/#new');
  await rot.click();
  await count.fill('60');
  await count.blur();
  await name.fill('Lake');
  await page.reload();

  await expect(rot).toBeChecked();
  await expect(count).toHaveValue('60');
  await expect(name).toHaveValue('');
});
