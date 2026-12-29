import { expect, Page, Route, test } from '@playwright/test';
import { colorsOf, settled } from './board';
import {
  closeAll,
  inPlaceButTheLast,
  isLocal,
  layLast,
  lines,
  localContext,
  makeRoom,
  openHere,
  say,
} from './jiggie-server';

test.skip(!isLocal, 'Needs a local Reaggie server: set REAGGIE_LOCAL to its origin.');

test.afterEach(({ browser }) => closeAll(browser));

test('who may roll back opens the replay before the solve, and restores there', async ({
  browser,
  baseURL,
}) => {
  const { id, secret } = await makeRoom();
  const page = await (await localContext(browser, baseURL!)).newPage();

  await openHere(page, id, 'Juno', secret);
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Replay' }).click();
  await expect(
    page.getByRole('dialog', { name: 'Replay' }).getByRole('button', { name: 'Restore to here' }),
  ).toBeVisible({ timeout: 20_000 });
});

test('room settings are dimmed without a right in the room', async ({ browser, baseURL }) => {
  const { id } = await makeRoom();
  const page = await (await localContext(browser, baseURL!)).newPage();
  const entry = page.getByRole('menuitem', { name: 'Room settings' });

  await openHere(page, id, 'Milo');
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await expect(entry).toHaveAttribute('aria-disabled', 'true');
  await expect(entry).toHaveAccessibleDescription(/Only the host can change this room\./);
  await entry.click({ force: true });
  await expect(page.getByTestId('host-tools')).toHaveCount(0);
});

test('the pictures of a room without a preview come once it is solved', async ({ browser, baseURL }) => {
  test.setTimeout(120_000);

  const { id } = await makeRoom({ preview: 'hide' }, inPlaceButTheLast);
  const page = await (await localContext(browser, baseURL!)).newPage();
  const menu = page.getByRole('button', { name: 'Menu', exact: true });
  const download = page.getByRole('menuitem', { name: 'Download the pictures' });

  await openHere(page, id, 'Juno');
  await menu.click();
  await expect(download).toHaveAttribute('aria-disabled', 'true');
  await expect(download).toHaveAccessibleDescription(/until the puzzle is solved\./);
  await page.keyboard.press('Escape');

  await layLast(page);
  await expect(page.locator('rejiggie-progress')).toContainText('100%');
  await menu.click();
  await expect(download).not.toHaveAttribute('aria-disabled', 'true');
});

test('a Jig-chan that was there before is not told on entering', async ({ browser, baseURL }) => {
  const { id } = await makeRoom({ juke: 'yes', jigchan: 'yes' });
  const [ours, late] = await Promise.all(
    [1, 2].map(async () => (await localContext(browser, baseURL!)).newPage()),
  );

  await openHere(ours, id, 'Juno');
  await say(ours, '/spawn');
  await expect(ours.locator('[data-helper]')).toHaveCount(1);
  await openHere(late, id, 'Milo');
  await expect(late.locator('[data-helper]')).toHaveCount(1);
  await say(late, 'good morning');
  await expect(lines(late)).toContainText('good morning');
  await expect(lines(late)).not.toContainText('called Jig-chan');
});

test('with the board switched off nothing that lives on it shows', async ({ browser, baseURL }) => {
  const { id } = await makeRoom();
  const page = await (await localContext(browser, baseURL!)).newPage();
  const onBoard = page.locator('rereaggie-board-things, rereaggie-board-effects, rejiggie-board-fun');

  await openHere(page, id, 'Juno');
  await expect(onBoard).toHaveCount(3);
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByRole('menuitem', { name: 'User settings' }).click();
  await page.getByRole('button', { name: 'Arrange panels' }).click();
  await page.getByRole('switch', { name: 'Board', exact: true }).click();
  await expect(onBoard).toHaveCount(0);
});

test('a Jig-chan wears what their server numbers it with', async ({ browser, baseURL }) => {
  const { id } = await makeRoom({ jigchan: 'yes' });
  const context = await localContext(browser, baseURL!);
  const variants = [36, 36, 72, 54];
  let putDown = () => {};

  await context.routeWebSocket(/\/ws/, socket => {
    const server = socket.connectToServer();
    const tell = (action: number, mascot: number, length: number, fill: (view: DataView) => void) => {
      const view = new DataView(new ArrayBuffer(5 + length));

      view.setUint8(0, 0xaa);
      view.setUint8(2, action);
      view.setInt16(3, mascot, true);
      fill(view);
      socket.send(Buffer.from(view.buffer));
    };

    server.onMessage(data => {
      socket.send(data);

      if (typeof data !== 'string' || (JSON.parse(data) as { type: string }).type !== 'ready') return;

      variants.forEach((variant, at) => {
        tell(0, at + 1, 4, view => view.setUint32(5, variant, true));
        tell(2, at + 1, 5, view => [...'win'].forEach((c, i) => view.setUint8(5 + i, c.charCodeAt(0))));
        tell(3, at + 1, 8, view => {
          view.setFloat32(5, 100 + at * 150, true);
          view.setFloat32(9, 200, true);
        });
      });
    });
    socket.onMessage(data => server.send(data));
    putDown = () =>
      tell(2, 1, 9, view => [...'landing'].forEach((c, i) => view.setUint8(5 + i, c.charCodeAt(0))));
  });

  const page = await context.newPage();

  await openHere(page, id, 'Juno');

  const pictures = () =>
    page
      .locator('[data-helper] > canvas:first-child')
      .evaluateAll(canvases => canvases.map(canvas => (canvas as HTMLCanvasElement).toDataURL()));

  await expect(page.locator('[data-helper]')).toHaveCount(variants.length);
  await expect
    .poll(async () => {
      const [ordinary, twin, rudolph, crossed] = await pictures();

      return ordinary === twin && new Set([ordinary, rudolph, crossed]).size;
    })
    .toBe(3);

  putDown();
  await page.waitForTimeout(1500);

  const [rested] = await pictures();

  await expect.poll(async () => (await pictures())[0]).not.toBe(rested);
});

test('pieces are dark while their picture is on its way, and when it cannot be had', async ({
  browser,
  baseURL,
}) => {
  const { id } = await makeRoom({}, undefined, 2);
  const pictures = new Set<string>();
  const held: Route[] = [];

  const enter = async (name: string, answer: (route: Route) => unknown) => {
    const context = await localContext(browser, baseURL!);
    const page = await context.newPage();

    await context.route(/\/assets\/pictures\//, route => void answer(route));
    await openHere(page, id, name);
    await expect(page.getByText('Opening the jiggie.fun room')).toHaveCount(0, { timeout: 20_000 });
    await expect(page.locator('rejiggie-loading-screen')).toHaveCount(0, { timeout: 20_000 });
    await settled(page);

    return page;
  };
  const darkOf = async (page: Page, puzzle: number) =>
    (await colorsOf(page))
      .filter(piece => piece.puzzle === puzzle)
      .map(({ color }) => color.every(part => part < 40));

  const gone = await enter('Milo', route => {
    pictures.add(route.request().url());

    return route.fulfill({ status: 404, body: '' });
  });

  for (const puzzle of [0, 1]) {
    const dark = await darkOf(gone, puzzle);

    expect(dark.length).toBeGreaterThan(10);
    expect(dark).not.toContain(false);
  }

  const [last] = [...pictures].slice(-1);
  const late = await enter('Juno', route =>
    route.request().url() === last ? held.push(route) : route.fallback(),
  );
  const darkCounts = async () =>
    [await darkOf(late, 0), await darkOf(late, 1)].map(all => all.filter(dark => dark).length);

  expect(held.length).toBeGreaterThan(0);
  await expect.poll(async () => (await darkCounts()).sort((a, b) => a - b)).toEqual([0, 24]);

  await Promise.all(held.splice(0).map(route => route.fallback()));
  await expect.poll(darkCounts, { timeout: 15_000 }).toEqual([0, 0]);
});
