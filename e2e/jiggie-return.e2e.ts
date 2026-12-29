import { BrowserContext, Page, expect, test } from '@playwright/test';
import { drag, pieceAt, placeOf, settled } from './board';
import {
  closeAll,
  cutOff,
  inPlaceButTheLast,
  isLocal,
  layLast,
  lines,
  localContext,
  makeRoom,
  openHere,
  openTools,
  say,
  tools,
} from './jiggie-server';

test.skip(!isLocal, 'Needs a local Reaggie server: set REAGGIE_LOCAL to its origin.');

test.afterEach(({ browser }) => closeAll(browser));

interface RoomPage {
  ng: {
    getComponent(el: Element): {
      reaggie: { rejoin(): void; replica: { groups(): unknown[] } };
      tabletop: {
        heldByOthers(): { pieces: readonly { id: string }[] }[];
        room: {
          clientId(): string;
          members(): { id: string; name: string }[];
        };
      };
    };
  };
}

const heldByOthers = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as RoomPage).ng
      .getComponent(document.querySelector('rejiggie-tabletop')!)
      .tabletop.heldByOthers()
      .flatMap(({ pieces }) => pieces.map(({ id }) => id)),
  );

const ownName = (page: Page) =>
  page.evaluate(() => {
    const { room } = (window as unknown as RoomPage).ng.getComponent(
      document.querySelector('rejiggie-tabletop')!,
    ).tabletop;

    return room.members().find(({ id }) => id === room.clientId())?.name;
  });

const groupCount = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as RoomPage).ng
        .getComponent(document.querySelector('ng-component')!)
        .reaggie.replica.groups().length,
  );

async function cuttable(context: BrowserContext) {
  const link = { opened: 0, away: false, silent: false, cut: () => Promise.resolve() };

  await context.routeWebSocket(/\/ws/, socket => {
    if (link.away) return void socket.close(cutOff);

    const server = socket.connectToServer();

    server.onMessage(message => void (link.silent || socket.send(message)));
    socket.onMessage(message => void (link.silent || server.send(message)));
    link.opened++;
    link.cut = async () => {
      link.away = true;
      await server.close();
      await socket.close(cutOff);
    };
  });

  return link;
}

const lost = (page: Page) => page.getByText('Connection lost.');

test('a piece let go while the connection was lost is free after it', async ({ browser, baseURL }) => {
  test.setTimeout(90_000);

  const { id } = await makeRoom();
  const [hers, theirs] = await Promise.all([1, 2].map(() => localContext(browser, baseURL!)));
  const link = await cuttable(theirs);
  const [juno, vesper] = await Promise.all([hers, theirs].map(context => context.newPage()));

  await openHere(juno, id, 'Juno');
  await openHere(vesper, id, 'Vesper');
  await settled(juno);

  const { x, y } = await pieceAt(juno, 'p-1-1');

  await juno.mouse.move(x, y);
  await juno.mouse.down();
  await juno.mouse.move(x + 40, y + 30, { steps: 5 });
  await expect.poll(() => heldByOthers(vesper), { timeout: 20_000 }).toEqual(['p-1-1']);

  await link.cut();
  await expect(lost(vesper)).toBeVisible({ timeout: 20_000 });
  await juno.mouse.up();
  link.away = false;
  await expect(lost(vesper)).toHaveCount(0, { timeout: 30_000 });
  await expect.poll(() => heldByOthers(vesper)).toEqual([]);
});

test('a player still knows their own row after the room is joined again', async ({ browser, baseURL }) => {
  test.setTimeout(60_000);

  const { id } = await makeRoom();
  const context = await localContext(browser, baseURL!);
  const link = await cuttable(context);
  const page = await context.newPage();

  await openHere(page, id, 'Juno');
  await page.evaluate(() =>
    (window as unknown as RoomPage).ng.getComponent(document.querySelector('ng-component')!).reaggie.rejoin(),
  );
  await expect.poll(() => link.opened).toBe(2);
  await expect.poll(() => ownName(page), { timeout: 20_000 }).toBe('Juno');
});

test('another account from another tab leaves the connection and the last moves alone', async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(90_000);

  const { id } = await makeRoom();
  const context = await localContext(browser, baseURL!);
  const link = await cuttable(context);
  const page = await context.newPage();

  await openHere(page, id, 'Juno');
  await settled(page);

  const from = await pieceAt(page, 'p-0-5');

  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 60, from.y + 40, { steps: 8 });
  await page.waitForTimeout(250);
  await page.mouse.up();
  await settled(page);

  const laid = await pieceAt(page, 'p-0-5');
  const account = await context.newPage();

  await account.goto('./#/account');
  await account.getByRole('button', { name: 'New account' }).click();
  await account.getByRole('textbox', { name: 'Display name' }).fill('Amber');
  await account.getByRole('textbox', { name: 'Display name' }).press('Enter');

  await expect(page.locator('rejiggie-roster')).toContainText('Amber', { timeout: 20_000 });

  const after = await pieceAt(page, 'p-0-5');

  expect(link.opened).toBe(1);
  expect(Math.hypot(after.boardX - laid.boardX, after.boardY - laid.boardY)).toBeLessThan(1);
});

test('nothing can be whispered to a player who left', async ({ browser, baseURL }) => {
  test.setTimeout(60_000);

  const { id } = await makeRoom();
  const [hers, theirs] = await Promise.all([1, 2].map(() => localContext(browser, baseURL!)));
  const [juno, vesper] = await Promise.all([hers, theirs].map(context => context.newPage()));

  await openHere(juno, id, 'Juno');
  await openHere(vesper, id, 'Vesper');
  await juno.locator('rejiggie-roster li').getByRole('button', { name: 'Vesper' }).click();
  await juno.getByRole('button', { name: 'Whisper', exact: true }).click();

  const field = juno.getByRole('textbox', { name: 'Whisper message' });

  await field.fill('hello there');
  await field.press('Enter');
  await expect(juno.locator('rejiggie-whisper-conversation li')).toContainText('hello there');

  await theirs.close();
  await expect(juno.locator('rejiggie-roster')).not.toContainText('Vesper');
  await expect(field).toBeDisabled();
  await expect(juno.locator('rejiggie-whisper-conversation')).toContainText("They've left the room");
  await expect(lines(juno)).not.toContainText('No such user');
});

test('a room deleted while the connection was lost says so', async ({ browser, baseURL }) => {
  test.setTimeout(90_000);

  const { id, secret } = await makeRoom();
  const [hers, theirs] = await Promise.all([1, 2].map(() => localContext(browser, baseURL!)));
  const link = await cuttable(theirs);
  const [juno, vesper] = await Promise.all([hers, theirs].map(context => context.newPage()));

  await openHere(juno, id, 'Juno', secret);
  await openHere(vesper, id, 'Vesper');
  await link.cut();
  await expect(lost(vesper)).toBeVisible({ timeout: 20_000 });

  await openTools(juno);
  await tools(juno).getByRole('button', { name: 'Delete the room' }).click();
  await juno.getByRole('button', { name: 'Delete it' }).click();
  await expect(juno.getByText('This room was deleted')).toBeVisible({ timeout: 15_000 });

  link.away = false;
  await expect(vesper.getByText('This room was deleted')).toBeVisible({ timeout: 30_000 });
});

test('one drop that joins more than ten pieces joins them all, on one connection', async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(120_000);

  const { id } = await makeRoom({}, inPlaceButTheLast);
  const [hers, theirs] = await Promise.all([1, 2].map(() => localContext(browser, baseURL!)));
  const link = await cuttable(theirs);
  const [juno, vesper] = await Promise.all([hers, theirs].map(context => context.newPage()));

  await openHere(juno, id, 'Juno');
  await openHere(vesper, id, 'Vesper');
  await settled(vesper);
  expect(await groupCount(vesper)).toBe(24);

  await layLast(vesper);
  await expect.poll(() => groupCount(vesper), { timeout: 20_000 }).toBe(1);
  await expect.poll(() => groupCount(juno)).toBe(1);
  expect(link.opened).toBe(1);
});

test('pieces moved without the room arrive when it is back, but not over a later move', async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(90_000);

  const { id } = await makeRoom();
  const [hers, theirs] = await Promise.all([1, 2].map(() => localContext(browser, baseURL!)));
  const link = await cuttable(theirs);
  const [juno, vesper] = await Promise.all([hers, theirs].map(context => context.newPage()));

  await openHere(juno, id, 'Juno');
  await openHere(vesper, id, 'Vesper');
  await settled(vesper);

  link.silent = true;
  await drag(vesper, 'p-0-0', 40, 30);
  await drag(vesper, 'p-1-1', 40, 30);
  await drag(juno, 'p-1-1', -40, 30);

  const [own, later] = [await placeOf(vesper, 'p-0-0'), await placeOf(juno, 'p-1-1')];

  await expect(lost(vesper)).toBeVisible({ timeout: 40_000 });
  link.silent = false;
  await expect(lost(vesper)).toHaveCount(0, { timeout: 30_000 });

  for (const page of [vesper, juno]) {
    await expect.poll(() => placeOf(page, 'p-0-0'), { timeout: 15_000 }).toEqual(own);
    await expect.poll(() => placeOf(page, 'p-1-1'), { timeout: 15_000 }).toEqual(later);
  }
});

test('a player goes on while the connection is lost, and the room has it afterwards', async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(120_000);

  const { id } = await makeRoom();
  const [hers, theirs] = await Promise.all([1, 2].map(() => localContext(browser, baseURL!)));
  const link = await cuttable(theirs);
  const [juno, vesper] = await Promise.all([hers, theirs].map(context => context.newPage()));

  await openHere(juno, id, 'Juno');
  await openHere(vesper, id, 'Vesper');
  await settled(vesper);
  await link.cut();
  await expect(vesper.getByText('Connection lost. You can keep playing.')).toBeVisible({ timeout: 20_000 });
  await expect(vesper.locator('rejiggie-roster li')).toHaveText(/Vesper\s*\(you\)/);

  await drag(vesper, 'p-0-0', 40, 30);
  await drag(vesper, 'p-1-1', 40, 30);
  await drag(juno, 'p-1-1', -40, 30);

  const picked = await pieceAt(vesper, 'p-2-4');

  await vesper.keyboard.down('Shift');
  await vesper.mouse.click(picked.x, picked.y);
  await vesper.keyboard.up('Shift');

  const { x, y } = await pieceAt(vesper, 'p-3-1');

  await vesper.mouse.move(x, y);
  await vesper.mouse.down();
  await vesper.mouse.move(x + 60, y - 40, { steps: 6 });

  const [own, later] = [await placeOf(vesper, 'p-0-0'), await placeOf(juno, 'p-1-1')];
  const inHand = await placeOf(vesper, 'p-3-1');

  link.away = false;
  await expect(lost(vesper)).toHaveCount(0, { timeout: 30_000 });
  await vesper.mouse.up();

  for (const page of [vesper, juno]) {
    await expect.poll(() => placeOf(page, 'p-0-0'), { timeout: 15_000 }).toEqual(own);
    await expect.poll(() => placeOf(page, 'p-1-1'), { timeout: 15_000 }).toEqual(later);
    await expect.poll(() => placeOf(page, 'p-3-1'), { timeout: 15_000 }).toEqual(inHand);
  }

  await expect(vesper.getByText('went back to its spot in the room')).toBeVisible({ timeout: 15_000 });
});

test('what was done right before the connection was lost is done after it', async ({ browser, baseURL }) => {
  test.setTimeout(90_000);

  const { id } = await makeRoom();
  const [hers, theirs] = await Promise.all([1, 2].map(() => localContext(browser, baseURL!)));
  const link = await cuttable(theirs);
  const [juno, vesper] = await Promise.all([hers, theirs].map(context => context.newPage()));

  await openHere(juno, id, 'Juno');
  await openHere(vesper, id, 'Vesper');
  await settled(vesper);

  await drag(vesper, 'p-0-0', 40, 30);

  const heard = await placeOf(vesper, 'p-0-0');

  await expect.poll(() => placeOf(juno, 'p-0-0'), { timeout: 15_000 }).toEqual(heard);

  link.silent = true;
  await drag(vesper, 'p-1-1', 40, 30);
  await say(vesper, 'said into nothing');

  const unheard = await placeOf(vesper, 'p-1-1');

  await expect(lost(vesper)).toBeVisible({ timeout: 40_000 });
  link.silent = false;
  await expect(lost(vesper)).toHaveCount(0, { timeout: 30_000 });

  for (const page of [vesper, juno]) {
    await expect.poll(() => placeOf(page, 'p-0-0'), { timeout: 15_000 }).toEqual(heard);
    await expect.poll(() => placeOf(page, 'p-1-1'), { timeout: 15_000 }).toEqual(unheard);
    await expect(lines(page).getByText('said into nothing')).toHaveCount(1);
  }
});

test('a first visit that gets no answer keeps trying until the room opens', async ({ browser, baseURL }) => {
  test.setTimeout(90_000);

  const { id } = await makeRoom();
  const context = await localContext(browser, baseURL!);
  const link = await cuttable(context);

  link.away = true;

  const page = await context.newPage();

  await page.goto(`./#/${id}`);
  await expect(lost(page)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('link', { name: 'Back to overview' })).toBeVisible();
  link.away = false;
  await expect(lost(page)).toHaveCount(0, { timeout: 30_000 });
  await expect(page.locator('rejiggie-roster li')).toContainText('(you)');
  await expect(lines(page)).not.toContainText('Connection');
  expect(link.opened).toBe(1);
});
