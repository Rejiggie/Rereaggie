import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { Locator, Page, WebSocketRoute, expect, test } from '@playwright/test';
import {
  RoomDebug,
  addresses,
  chooseAction,
  closeAll,
  drawAnswer,
  drawNote,
  cutOff,
  drawnThere,
  isLocal,
  joinPieces,
  layLast,
  lines,
  localContext,
  makeRoom,
  openHere,
  openThere,
  openTools,
  say,
  saying,
  sayThere,
  startPoll,
  tools,
  writePoll,
} from './jiggie-server';
import { pieceAt, settled } from './board';

test.skip(!isLocal, 'Needs a local Reaggie server: set REAGGIE_LOCAL to its origin.');

const shots = 'test-results/pictures';

test.beforeAll(() => {
  mkdirSync(shots, { recursive: true });
});

test.afterEach(({ browser }) => closeAll(browser));

async function still(page: Page) {
  await settled(page);

  let last = await pieceAt(page, 'p-0-0');

  await expect(async () => {
    const before = last;

    last = await pieceAt(page, 'p-0-0');
    expect(Math.hypot(last.boardX - before.boardX, last.boardY - before.boardY)).toBe(0);
  }).toPass({ intervals: [300], timeout: 10_000 });
}

const boardOf = (page: Page) =>
  page.evaluate(() => {
    const { reaggie } = (window as unknown as RoomDebug).ng.getComponent(
      document.querySelector('ng-component')!,
    );

    return { width: reaggie.replica.room!.boardWidth, height: reaggie.replica.room!.boardHeight };
  });

async function dragHandle(page: Page, name: string, dx: number, dy: number) {
  const box = (await page.getByTestId(`table-handle-${name}`).boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 6 });
  await page.mouse.up();
}

const balanceOf = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as RoomDebug).ng
      .getComponent(document.querySelector('rejiggie-tabletop')!)
      .tabletop.room.balance(),
  );

const moodOf = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as RoomDebug).ng
        .getComponent(document.querySelector('rejiggie-tabletop')!)
        .tabletop.room.helpers()[0]?.state,
  );

const widthOf = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as RoomDebug).ng.getComponent(document.querySelector('rejiggie-tabletop')!).tabletop
        .width,
  );

const placeOf = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as RoomDebug).ng
        .getComponent(document.querySelector('rejiggie-tabletop')!)
        .tabletop.room.helpers()[0].x,
  );

async function pressOn(
  page: Page,
  selector: string,
  {
    outside,
    took,
  }: {
    outside?: { x: number; y: number; width: number; height: number };
    took?: () => Promise<boolean>;
  } = {},
) {
  await expect(async () => {
    const at = await page.evaluate(
      ([wanted, box]) => {
        const middles = [...document.querySelectorAll(wanted)].map(element => {
          const { x, y, width, height } = element.getBoundingClientRect();

          return { element, x: x + width / 2, y: y + height / 2 };
        });
        const free = middles.find(
          ({ element, x, y }) =>
            element.contains(document.elementFromPoint(x, y)) &&
            !(box && x > box.x && x < box.x + box.width && y > box.y && y < box.y + box.height),
        );

        return free && { x: free.x, y: free.y };
      },
      [selector, outside] as const,
    );

    expect(at).toBeTruthy();
    await page.mouse.move(at!.x, at!.y);
    await page.mouse.down();

    if (!took) return;

    try {
      await expect.poll(took, { timeout: 2000 }).toBe(true);
    } catch (error) {
      await page.mouse.up();
      throw error;
    }
  }).toPass({ timeout: 25_000 });
}

test('chat and the player list show the same people on both pages', async ({ browser, baseURL }) => {
  test.setTimeout(120_000);

  const { id, secret } = await makeRoom();
  const ours = await (await localContext(browser, baseURL!)).newPage();
  const theirs = await (await localContext(browser, baseURL!)).newPage();

  await openHere(ours, id, 'Juno', secret);
  await openThere(theirs, id, 'Vesper');

  await expect(ours.locator('rejiggie-roster')).toContainText('Juno', { timeout: 20_000 });
  await expect(ours.locator('rejiggie-roster')).toContainText('Vesper', { timeout: 20_000 });

  await drawnThere(theirs);

  await say(ours, 'hello from here');
  await expect(theirs.getByText('hello from here')).toBeVisible({ timeout: 10_000 });
  await expect(lines(ours)).toContainText('hello from here');

  await sayThere(theirs, 'hello from there');
  await expect(lines(ours)).toContainText('hello from there');

  await theirs.screenshot({ path: join(shots, 'room-1-reaggie.png') });
  await ours.screenshot({ path: join(shots, 'room-1-rejiggie.png') });
  await theirs.screenshot({ path: join(shots, 'room-1-reaggie.png') });
});

test('an edited and a deleted line reach the other pages', async ({ browser, baseURL }) => {
  test.setTimeout(90_000);

  const { id, secret } = await makeRoom();
  const contexts = await Promise.all([1, 2, 3, 4].map(() => localContext(browser, baseURL!)));

  const [ours, second, theirs, late] = await Promise.all(contexts.map(context => context.newPage()));

  await Promise.all([openHere(ours, id, 'Juno', secret), openThere(theirs, id, 'Vesper')]);
  await openHere(second, id, 'Milo');
  await drawnThere(theirs);

  await say(ours, 'tea at four');
  await expect(theirs.getByText('tea at four')).toBeVisible();

  const line = lines(ours).locator('li', { hasText: 'tea at four' });

  await line.hover();
  await line.getByRole('button', { name: 'Edit this message' }).click();
  await say(ours, 'tea at five');
  await expect(lines(second)).toContainText('tea at five');
  await expect(theirs.getByText('tea at five')).toBeVisible();

  await say(ours, 'gone soon');
  await expect(theirs.getByText('gone soon')).toBeVisible();

  const doomed = lines(ours).locator('li', { hasText: 'gone soon' });

  await doomed.hover();
  await doomed.getByRole('button', { name: 'Delete this message' }).click();
  await ours.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(theirs.getByText('gone soon')).toHaveCount(0);
  await expect(lines(second)).not.toContainText('gone soon');

  await say(second, 'mine to keep');

  const kept = lines(second).locator('li', { hasText: 'mine to keep' });

  await kept.hover();
  await kept.getByRole('button', { name: 'Delete this message' }).click();
  await second.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(lines(second)).toContainText("You can't delete messages here");
  await expect(lines(ours)).toContainText('mine to keep');

  await openHere(late, id, 'Late');
  await expect(lines(late)).toContainText('tea at five');
});

test('a whisper reaches only who it is for', async ({ browser, baseURL }) => {
  const { id } = await makeRoom();
  const [ours, second, third] = await Promise.all(
    [1, 2, 3].map(async () => (await localContext(browser, baseURL!)).newPage()),
  );

  await openHere(ours, id, 'Juno');
  await openHere(second, id, 'Milo');
  await openHere(third, id, 'Vesper');
  await expect(ours.locator('rejiggie-roster')).toContainText('Vesper');
  await say(second, 'here I am');
  await lines(ours).getByRole('button', { name: 'Milo' }).click();

  const conversation = ours.getByRole('dialog', { name: 'Whispers' });
  const arrived = second.getByRole('button', { name: 'Whispers', exact: true });

  await expect(conversation.getByRole('tab', { name: 'Whisper with Milo' })).toBeVisible();
  await conversation.getByRole('textbox', { name: 'Whisper message' }).fill('only for you');
  await ours.keyboard.press('Enter');
  await expect(conversation).toContainText('only for you');
  await expect(arrived).toContainText('1');
  await arrived.click();
  await expect(second.getByRole('dialog', { name: 'Whispers' })).toContainText('only for you');
  await ours.keyboard.press('Escape');
  await say(ours, 'for all');
  await expect(lines(third)).toContainText('for all');
  await expect(third.locator('body')).not.toContainText('only for you');
});

test('a host renames the room, sets its rules and hands out rights', async ({ browser, baseURL }) => {
  test.setTimeout(90_000);

  const { id, secret } = await makeRoom();
  const contexts = await Promise.all([1, 2].map(() => localContext(browser, baseURL!)));

  const [ours, second] = await Promise.all(contexts.map(context => context.newPage()));

  await openHere(ours, id, 'Juno', secret);
  await openHere(second, id, 'Milo');
  await openTools(ours);
  await tools(ours).getByRole('textbox', { name: 'Room name' }).fill('Tea garden');
  await tools(ours).getByRole('button', { name: 'Rename' }).click();
  await expect(second.locator('rejiggie-roster')).toContainText('Tea garden');

  await tools(ours).getByRole('textbox', { name: 'Room name' }).fill('Tea ho');
  await tools(ours).getByRole('switch', { name: 'No locking pieces' }).click();
  await expect(tools(ours).getByRole('textbox', { name: 'Room name' })).toHaveValue('Tea ho');

  await tools(ours).getByRole('button', { name: 'Give rights' }).click();
  await tools(ours).getByRole('checkbox', { name: 'Change the rules' }).click();
  await tools(ours).screenshot({ path: join(shots, 'host-tools.png') });
  await tools(ours).getByRole('button', { name: 'Give these' }).click();
  await openTools(second);
  await expect(tools(second).getByRole('switch', { name: 'No locking pieces' })).toBeChecked();
  await expect(tools(second).getByRole('switch', { name: 'No locking pieces' })).toBeEnabled();

  for (const name of ['Solving by stacking', 'No voting to kick']) {
    const [here, there] = [ours, second].map(page => tools(page).getByRole('switch', { name }));
    const before = await here.isChecked();

    await here.click();
    await expect(there).toBeChecked({ checked: !before });
  }
});

test('notes, a poll and Jig-chan show on the board', async ({ browser, baseURL }) => {
  test.setTimeout(90_000);

  const { id, secret } = await makeRoom({ juke: 'yes', jigchan: 'yes' });
  const ours = await (await localContext(browser, baseURL!)).newPage();
  const second = await (await localContext(browser, baseURL!)).newPage();

  await openHere(ours, id, 'Juno', secret);
  await openHere(second, id, 'Milo');
  await drawNote(ours, 'edges here');
  await expect(second.getByTestId('board-note')).toHaveText(['edges here']);

  await startPoll(ours, 'Tea?');
  await expect(second.getByTestId('poll-question')).toContainText('Tea?');
  await expect(second.getByTestId('kitten').first()).toBeVisible();

  await say(ours, '/spawn');
  await expect(second.locator('[data-helper]')).toHaveCount(1);
  await second.screenshot({ path: join(shots, 'board-things.png') });
});

test('on a phone the texts of a poll keep clear of the panels, and Escape brings its form back', async ({
  browser,
  baseURL,
}) => {
  const { id, secret } = await makeRoom();
  const page = await (await localContext(browser, baseURL!, { width: 390, height: 844 })).newPage();
  const covered = (text: Locator) =>
    text.evaluate(element => {
      const a = element.getBoundingClientRect();

      return [...document.querySelectorAll('rejiggie-panel > *')].filter(panel => {
        const b = panel.getBoundingClientRect();

        return b.width && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
      }).length;
    });
  const hint = page.locator('rejiggie-area-draw [popover]');

  await openHere(page, id, 'Juno', secret);
  await writePoll(page, 'Tea?', ['yes', 'no']);
  await expect(hint).toBeVisible();
  await expect.poll(() => covered(hint)).toBe(0);

  await page.keyboard.press('Escape');
  await expect(page.getByRole('textbox', { name: 'Question' })).toHaveValue('Tea?');

  await page.getByRole('button', { name: 'Draw the areas' }).click();
  await drawAnswer(page, { x: 40, y: 300, width: 120, height: 120 });
  await drawAnswer(page, { x: 200, y: 300, width: 120, height: 120 });
  await expect.poll(() => covered(page.getByTestId('poll-question'))).toBe(0);
});

test('a kitten held when its poll ends stays put in the next poll', async ({ browser, baseURL }) => {
  test.setTimeout(90_000);

  const { id, secret } = await makeRoom();
  const ours = await (await localContext(browser, baseURL!)).newPage();
  const second = await (await localContext(browser, baseURL!)).newPage();
  const kitten = second.getByTestId('kitten').first();
  const ask = async (question: string) => {
    await startPoll(ours, question);
    await expect(second.getByTestId('poll-question')).toContainText(question);
  };

  await openHere(ours, id, 'Juno', secret);
  await openHere(second, id, 'Milo');
  await ask('Tea?');
  await settled(second);
  await kitten.hover();
  await second.mouse.down();
  await chooseAction(ours, 'Close poll');
  await expect(kitten).toHaveCount(0);
  await second.mouse.up();

  await ask('Cake?');
  await kitten.hover();

  const place = (await kitten.boundingBox())!;
  const [x, y] = [place.x + place.width / 2, place.y + place.height / 2];

  await second.mouse.move(x + 6, y + 6, { steps: 4 });
  await second.waitForTimeout(300);
  expect(await kitten.boundingBox()).toEqual(place);
});

test('what the room has no use for is not drawn, and a menu row that is off says why', async ({
  browser,
  baseURL,
}) => {
  const without = await makeRoom();
  const page = await (await localContext(browser, baseURL!)).newPage();
  const panel = (id: string) => page.locator(`rejiggie-panel[panel="${id}"]`);
  const menu = page.getByRole('button', { name: 'Menu', exact: true });
  const entry = (name: string) => page.getByRole('menuitem', { name });

  await openHere(page, without.id, 'Juno');

  for (const id of ['bingo', 'jukebox', 'helper']) await expect(panel(id)).toBeHidden();

  await panel('actions').getByRole('button', { name: 'Actions' }).click();
  await expect(
    page.getByRole('dialog', { name: 'Actions' }).getByRole('button', { name: 'Bingo' }),
  ).toBeEnabled();
  await page.keyboard.press('Escape');

  await menu.click();
  await expect(entry('Replay')).toHaveAttribute('aria-disabled', 'true');
  await expect(entry('Replay')).toHaveAccessibleDescription(/Once the puzzle is solved\./);
  await expect(entry('Resize the table')).toHaveCount(0);
  await expect(entry('Feedback room')).toHaveAttribute('href', /#\/rereaggie-feedback$/);
  await page.screenshot({ path: join(shots, 'limits.png') });

  await entry('User settings').click();
  await page.getByRole('button', { name: 'Arrange panels' }).click();
  await expect(
    page.getByRole('toolbar', { name: 'Arrange panels' }).getByRole('button', { name: 'Bingo' }),
  ).toBeVisible();

  const quiet = await makeRoom({ juke: 'yes' });

  await openHere(page, quiet.id, 'Juno');
  await expect(panel('jukebox')).toBeVisible();

  await expect(panel('helper')).toBeHidden();

  await expect(page).toHaveTitle(/ · Re:reaggie$/);
  await menu.click();
  await entry('Back to overview').click();
  await expect(page).toHaveURL(/\/rereaggie\/(#\/)?$/);
  await expect(page).toHaveTitle('Re:reaggie');
});

test('a room without a jukebox has no place for it, and keeps the one it is given while arranging', async ({
  browser,
  baseURL,
}) => {
  const { id } = await makeRoom();
  const page = await (await localContext(browser, baseURL!)).newPage();
  const panel = (name: string) => page.locator(`rejiggie-panel[panel="${name}"]`);
  const jukebox = panel('jukebox').getByRole('group', { name: 'Jukebox', exact: true });
  const afterCounter = async () => {
    const counter = (await panel('progress').boundingBox())!;
    const actions = (await panel('actions').boundingBox())!;

    return Math.round(actions.x - counter.x - counter.width);
  };
  const arrange = async () => {
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await page.getByRole('menuitem', { name: 'User settings' }).click();
    await page.getByRole('button', { name: 'Arrange panels' }).click();
    await expect(jukebox).toBeVisible();
  };
  const done = async () => {
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(panel('jukebox')).toBeHidden();
  };

  await openHere(page, id, 'Juno');
  await expect(panel('actions')).toBeVisible();
  await expect(panel('jukebox')).toBeHidden();
  await expect.poll(afterCounter).toBe(12);
  await arrange();

  const before = (await jukebox.boundingBox())!;

  expect(Math.round(before.width)).toBe(420);

  const [x, y] = [before.x + before.width / 2, before.y + before.height / 2];

  await page.keyboard.down('Alt');
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 300, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up('Alt');
  await done();
  await arrange();
  expect(Math.round((await jukebox.boundingBox())!.y - before.y)).toBe(300);
  await done();
});

test('what a player may not do in the room says why at the pointer', async ({ browser, baseURL }) => {
  test.setTimeout(60_000);

  const { id, secret } = await makeRoom();
  const host = await (await localContext(browser, baseURL!)).newPage();
  const page = await (await localContext(browser, baseURL!)).newPage();

  await openHere(host, id, 'Juno', secret);
  await openHere(page, id, 'Milo');
  await openTools(host);
  await tools(host).getByRole('button', { name: 'Give rights' }).click();
  await tools(host).getByRole('checkbox', { name: 'Slow mode' }).check();
  await tools(host).getByRole('button', { name: 'Give these' }).click();
  await openTools(page);

  const restart = tools(page).getByRole('button', { name: 'Restart the room' });

  await restart.hover();
  await expect(restart).toBeDisabled();
  await expect(page.locator('.j-note')).toContainText('with this right can do it: Restart the room');
  await tools(page).getByText('No preview').hover();
  await expect(page.locator('.j-note')).toContainText('with this right can do it: Change the rules');
});

test('what only this page holds is still in the chat, once, after a lost connection', async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(90_000);

  const { id } = await makeRoom();
  const context = await localContext(browser, baseURL!);
  let socket: WebSocketRoute | undefined;
  let away = false;

  await context.routeWebSocket(/\/ws/, opened => {
    if (away) return void opened.close(cutOff);

    socket = opened;
    opened.connectToServer();
  });

  const page = await context.newPage();
  const other = await (await localContext(browser, baseURL!)).newPage();

  await openHere(page, id, 'Juno');
  await say(page, 'mine to keep');

  const said = lines(page).locator('li', { hasText: 'mine to keep' });

  await said.hover();
  await said.getByRole('button', { name: 'Delete this message' }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();

  const refused = lines(page).locator('li', { hasText: "You can't delete messages here" });
  const lost = page.getByText('Connection lost.');

  await expect(refused).toHaveCount(1);
  away = true;
  await socket!.close(cutOff);
  await expect(lost).toBeVisible({ timeout: 20_000 });
  await say(page, 'my internet is bad');
  await expect(page.getByTestId('chat-unsent')).toContainText('my internet is bad');
  away = false;
  await expect(lost).toHaveCount(0, { timeout: 30_000 });
  await openHere(other, id, 'Vesper');
  await expect(lines(other).locator('li', { hasText: 'my internet is bad' })).toHaveCount(1);
  await expect(page.getByTestId('chat-unsent')).toHaveCount(0);

  await say(page, 'back again');
  await expect(lines(page)).toContainText('back again');
  await expect(refused).toHaveCount(1);
  await expect(said).toHaveCount(1);
});

test('deleting the room tells everyone in it', async ({ browser, baseURL }) => {
  const { id, secret } = await makeRoom();
  const contexts = await Promise.all([1, 2].map(() => localContext(browser, baseURL!)));

  const [ours, second] = await Promise.all(contexts.map(context => context.newPage()));

  await openHere(ours, id, 'Juno', secret);
  await openHere(second, id, 'Milo');
  await openTools(ours);
  await tools(ours).getByRole('button', { name: 'Delete the room' }).click();
  await ours.getByRole('button', { name: 'Delete it' }).click();
  await expect(second.getByText('This room was deleted')).toBeVisible({ timeout: 15_000 });
});

test('a host closes, hides and slows the room, and makes another player host', async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(60_000);

  const { id, secret } = await makeRoom();
  const [ours, second] = await Promise.all(
    [1, 2].map(async () => (await localContext(browser, baseURL!)).newPage()),
  );

  await openHere(ours, id, 'Juno', secret);
  await openHere(second, id, 'Milo');
  await openTools(ours);

  const press = (name: RegExp) => tools(ours).getByRole('button', { name }).click();

  await press(/^Close or open/);
  await expect(lines(second)).toContainText('The room is now locked');

  const hidden = (page: Page) => tools(page).getByRole('switch', { name: 'Private' });

  await expect(hidden(ours)).toBeChecked();
  await hidden(ours).click();
  await expect(lines(second)).toContainText('This room is now public');
  await expect(hidden(ours)).not.toBeChecked();
  await hidden(ours).click();
  await expect(lines(second)).toContainText('This room is now private');
  await expect(hidden(ours)).toBeChecked();
  await press(/slow mode/i);
  await expect(lines(ours)).toContainText('Slow mode was enabled');
  await press(/slow mode/i);
  await expect(lines(ours)).toContainText('Slow mode was disabled');
  await press(/^Give rights/);
  await press(/^Make host too/);
  await openTools(second);
  await expect(tools(second).getByRole('button', { name: 'Delete the room' })).toBeEnabled();
  await expect(hidden(second)).toBeChecked();
});

test('a room made private while it is played leaves the list, and its clone starts private', async ({
  browser,
  baseURL,
}) => {
  const name = `quiet ${Date.now().toString(36)}`;
  const { id, secret } = await makeRoom({ name, listable: 'yes' });
  const context = await localContext(browser, baseURL!);
  const [page, front] = [await context.newPage(), await context.newPage()];

  await openHere(page, id, 'Juno', secret);
  await front.goto('./');
  await expect(front.getByText(name)).toBeVisible({ timeout: 20_000 });

  await openTools(page);
  await expect(tools(page).getByRole('switch', { name: 'Private' })).not.toBeChecked();
  await tools(page).getByRole('switch', { name: 'Private' }).click();
  await expect(tools(page).getByRole('switch', { name: 'Private' })).toBeChecked();
  await page.keyboard.press('Escape');
  await expect(front.getByText(name)).toBeHidden({ timeout: 20_000 });

  await page.getByRole('button', { name: 'Menu', exact: true }).click();

  const [clone] = await Promise.all([
    context.waitForEvent('page'),
    page.getByRole('menuitem', { name: 'Clone room' }).click(),
  ]);

  await expect(clone.getByRole('switch', { name: 'Private' })).toBeChecked();
});

test('a player is voted against, kicked and let back in', async ({ browser, baseURL }) => {
  test.setTimeout(60_000);

  const { id, secret } = await makeRoom({ votekick: 'yes' });
  const [ours, second] = await Promise.all(
    [1, 2].map(async () => (await localContext(browser, baseURL!)).newPage()),
  );

  await openHere(ours, id, 'Juno', secret);
  await openHere(second, id, 'Milo');

  const milo = ours.locator('rejiggie-roster li').getByRole('button', { name: 'Milo' });

  await milo.click();
  await ours.getByRole('button', { name: 'Vote to kick' }).click();
  await expect(second.locator('body')).toContainText('1/2');
  await milo.click();
  await ours.getByRole('button', { name: 'Kick and block', exact: true }).click();
  await expect(second.getByText('You were removed from this room')).toBeVisible();
  await expect(ours.locator('rejiggie-roster')).not.toContainText('Milo');

  await openTools(ours);
  await tools(ours)
    .getByRole('button', { name: /back in/ })
    .click();
  await expect(async () => {
    await second.reload();
    await expect(ours.locator('rejiggie-roster')).toContainText('Milo', { timeout: 8_000 });
  }).toPass({ timeout: 25_000 });
});

test("notes, a poll, kittens, Jig-chan and emotes are the same on Reaggie's page", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(90_000);

  const { id, secret } = await makeRoom({ juke: 'yes', jigchan: 'yes' });
  const [ours, second, theirs] = await Promise.all(
    [1, 2, 3].map(async () => (await localContext(browser, baseURL!)).newPage()),
  );

  await Promise.all([openHere(ours, id, 'Juno', secret), openThere(theirs, id, 'Vesper')]);
  await openHere(second, id, 'Milo');
  await drawnThere(theirs);

  await drawNote(ours, 'edges here');
  await startPoll(ours, 'Tea?');
  await expect(second.getByTestId('kitten').first()).toBeVisible();
  await still(second);

  const votes = (page: Page) => page.getByTestId('votes').allInnerTexts();
  const before = Number((await votes(second))[1]);
  const answer = second.getByTestId('board-thing').filter({ hasText: 'no' });
  const to = (await answer.boundingBox())!;

  await pressOn(second, '[data-testid=kitten]', { outside: to });
  await second.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
  await second.mouse.up();
  await expect.poll(async () => Number((await votes(ours))[1])).toBeGreaterThan(before);

  await theirs.screenshot({ path: join(shots, 'extras-reaggie.png') });
  await second.screenshot({ path: join(shots, 'extras-rejiggie.png') });

  await chooseAction(ours, 'Close poll');
  await expect(lines(second)).toContainText('Here are the results!');
  await expect(second.getByTestId('kitten')).toHaveCount(0);
  await say(second, '/spawn');
  await expect(second.locator('[data-helper]')).toBeVisible();
  await expect(ours.locator('[data-helper]')).toHaveCount(1);

  const menu = second.getByRole('button', { name: 'Jig-chan', exact: true });

  await menu.click();
  await second.getByRole('button', { name: 'Find Jig-chan' }).click();
  await menu.click();
  await pressOn(second, '[data-helper]', { took: async () => (await moodOf(second)) === 'held' });

  const start = await placeOf(second);
  const held = (await second.locator('[data-helper]').boundingBox())!;
  const inward = start < (await widthOf(second)) / 2 ? 250 : -250;

  await second.mouse.move(held.x + held.width / 2 + inward, 400, { steps: 10 });

  await expect.poll(async () => Math.abs((await placeOf(second)) - start)).toBeGreaterThan(150);
  await expect.poll(async () => Math.abs((await placeOf(ours)) - (await placeOf(second)))).toBeLessThan(60);
  await second.mouse.up();
  await expect.poll(() => moodOf(second)).not.toBe('held');
});

test("the jukebox shows Reaggie's song and price, and plays it from Reaggie's server", async ({
  browser,
  baseURL,
}) => {
  const { id } = await makeRoom({ juke: 'yes' });
  const context = await localContext(browser, baseURL!);
  const song = { id: 'abcdefghijk', title: 'Tea for two', channel: 'Quiet Hours', skip: false, playcount: 0 };

  await saying(context, [
    { type: 'points', qty: 12 },
    {
      type: 'playlist',
      playlist: [
        song,
        { ...song, id: 'lmnopqrstuv', title: 'Second cup' },
        { ...song, id: 'wxyzabcdefg', title: 'Played before', playcount: 1 },
      ],
      currentlyPlaying: song.id,
      ext: 'webm',
      timeStarted: Date.now(),
      minPrice: 4,
    },
  ]);

  const page = await context.newPage();
  const asked: string[] = [];

  page.on('request', request => asked.push(request.url()));
  await openHere(page, id, 'Juno');
  await expect(page.locator('rejiggie-jukebox')).toContainText('Tea for two');
  await expect(page.locator('rejiggie-points')).toContainText('12');
  await page.mouse.click(600, 600);
  await expect.poll(() => asked.filter(url => url.includes(song.id))).toHaveLength(1);
  expect(asked.find(url => url.includes(song.id))).toContain('/assets/pictures/abcdefghijk.webm');
  await page.getByRole('button', { name: 'Open the jukebox' }).click();
  await expect(page.getByRole('heading', { name: 'Plays again later' })).toBeVisible();
  await expect(page.getByText('Played before')).toBeVisible();
  await page.screenshot({ path: join(shots, 'jukebox.png') });
});

test('a host puts loose pieces back where they began, and brings an earlier board back', async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(60_000);

  const { id, secret } = await makeRoom();
  const [ours, second] = await Promise.all(
    [1, 2].map(async () => (await localContext(browser, baseURL!)).newPage()),
  );

  await openHere(ours, id, 'Juno', secret);
  await openHere(second, id, 'Milo');
  await still(ours);
  await still(second);

  const began = await pieceAt(ours, 'p-0-0');
  const offBy = async (page: Page) => {
    const { x, y } = await pieceAt(page, 'p-0-0');

    return Math.hypot(x - began.x, y - began.y);
  };
  const drag = async () => {
    await ours.mouse.move(began.x, began.y);
    await ours.mouse.down();
    await ours.mouse.move(began.x - 20, began.y - 45, { steps: 6 });
    await ours.mouse.up();
    await expect.poll(() => offBy(second)).toBeGreaterThan(15);
  };

  await drag();
  await openTools(ours);
  await tools(ours).getByRole('button', { name: 'Put loose pieces back' }).click();
  await expect.poll(() => offBy(second)).toBeLessThan(2);

  await drag();
  await ours.getByRole('button', { name: 'Menu', exact: true }).click();
  await ours.getByRole('menuitem', { name: 'Replay' }).click();

  const history = ours.getByRole('dialog', { name: 'Replay' });

  await expect(history.getByRole('button', { name: 'Restore to here' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await history.getByRole('slider').press('Home');
  await history.getByRole('button', { name: 'Restore to here' }).click();
  await ours.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect.poll(() => offBy(second)).toBeLessThan(2);
  await expect.poll(() => offBy(ours)).toBeLessThan(2);
});

test('the last piece ends the room, with the same ranking on both pages', async ({ browser, baseURL }) => {
  test.setTimeout(90_000);

  const { id, secret } = await makeRoom({ scores: 'yes' });
  const contexts = await Promise.all([1, 2].map(() => localContext(browser, baseURL!)));
  const [ours, theirs] = await Promise.all(contexts.map(context => context.newPage()));

  await Promise.all([openHere(ours, id, 'Juno', secret), openThere(theirs, id, 'Vesper')]);
  await drawnThere(theirs);
  await still(ours);
  await joinPieces(id, 'Milo', 23, '10.251.1.1');

  const roster = ours.locator('rejiggie-roster');

  await expect(roster).toContainText(/22/);
  await layLast(ours);
  await expect(ours.locator('rejiggie-progress')).toContainText('100%');
  await expect(roster).toContainText(/Juno\s*\(you\)\s*1/);
  await theirs.getByRole('radio', { name: 'Toggle scores' }).click();
  await expect(theirs.getByText('22 points')).toBeVisible();
  await expect(theirs.getByText('1 points')).toBeVisible();
  await expect(roster).toContainText(/Other \(1\)\s*22/);
  await ours.waitForTimeout(1500);
  await ours.screenshot({ path: join(shots, 'finished-rejiggie.png') });
  await theirs.screenshot({ path: join(shots, 'finished-reaggie.png') });
  await ours.reload();
  await expect(roster).toContainText(/Other \(1\)\s*22/, { timeout: 20_000 });
});

test('the end card has the ranking of a solved room, and stays down once pulled down', async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(90_000);

  const { id, secret } = await makeRoom({ scores: 'yes' });
  const ours = await (await localContext(browser, baseURL!)).newPage();

  await openHere(ours, id, 'Juno', secret);
  await still(ours);
  await joinPieces(id, 'Vesper', 23, '10.251.7.1');
  await expect(ours.locator('rejiggie-roster')).toContainText(/22/);

  const card = ours.getByTestId('end-card');
  const button = card.getByRole('button', { name: 'Results' });
  const replay = card.getByRole('button', { name: 'Replay' });
  const podium = card.getByTestId('podium').getByRole('listitem');

  await ours.route(/\/api\/search/, route =>
    route.fulfill({
      json: [
        { id: 'quiet', name: 'Quiet', players: 1, completion: 0.2 },
        { id: 'busy', name: 'Busy', players: 7, completion: 0.4 },
        { id: 'solved', name: 'Solved', players: 9, completion: 1 },
      ],
    }),
  );
  await expect(card).toHaveCount(0);
  await layLast(ours);
  await expect(podium).toHaveCount(2, { timeout: 15_000 });
  await expect(card.getByRole('link', { name: 'Next: Busy' })).toHaveAttribute('href', /#\/busy$/);
  await expect(podium.nth(0)).toContainText('Vesper');
  await expect(podium.nth(0)).toContainText('22');
  await expect(podium.nth(1)).toContainText('Juno');
  await expect(card.getByRole('link', { name: /report a bug|mail/i })).toHaveCount(0);
  await expect(card.locator('.fall')).toHaveCount(21, { timeout: 10_000 });
  await expect(lines(ours)).not.toContainText('Leaderboard');
  await ours.waitForTimeout(1500);
  await ours.screenshot({ path: join(shots, 'end-card.png') });

  await button.click();
  await expect(replay).not.toBeInViewport();
  await ours.reload();
  await expect(button).toBeInViewport({ timeout: 20_000 });
  await expect(replay).not.toBeInViewport();

  await button.click();
  await expect(replay).toBeInViewport();
  await expect(podium).toHaveCount(2, { timeout: 15_000 });
  await replay.click();
  await expect(ours.getByRole('dialog', { name: 'Replay' }).getByRole('slider')).toBeVisible({
    timeout: 20_000,
  });
});

test('Jig-chan is fed and patted, and the points for her cakes go', async ({ browser, baseURL }) => {
  test.setTimeout(90_000);

  const { id, secret } = await makeRoom({ juke: 'yes', jigchan: 'yes' });
  const contexts = await Promise.all([1, 2].map(() => localContext(browser, baseURL!)));
  const [ours, theirs] = await Promise.all(contexts.map(context => context.newPage()));

  await joinPieces(id, 'Juno', 6, addresses.get(contexts[0])!);
  await Promise.all([openHere(ours, id, 'Juno', secret), openThere(theirs, id, 'Vesper')]);
  await drawnThere(theirs);

  await expect.poll(() => balanceOf(ours)).toBe(5);

  const mascot = ours.locator('[data-helper]').first();

  const menu = ours.getByRole('button', { name: 'Jig-chan', exact: true });

  await menu.click();
  await ours.waitForTimeout(500);
  await ours.screenshot({ path: join(shots, 'mascot-actions.png') });
  await ours.getByRole('button', { name: /Call Jig-chan/ }).click();
  await expect(mascot).toBeVisible();
  await ours.screenshot({ path: join(shots, 'mascot-actions.png') });
  await ours.getByRole('button', { name: 'Find Jig-chan' }).click();
  await ours.getByRole('button', { name: /Feed/ }).click();
  await ours.getByRole('button', { name: /Feed/ }).click();
  await menu.click();
  await pressOn(ours, '[data-helper]', {
    took: async () => (await lines(ours).innerText()).includes('that was delicious'),
  });
  await ours.mouse.up();
  await expect.poll(() => balanceOf(ours)).toBe(3);

  await menu.click();
  await ours.getByRole('button', { name: 'Find Jig-chan' }).click();
  await ours.getByRole('button', { name: /Pat/ }).click();
  await menu.click();
  await pressOn(ours, '[data-helper]', { took: async () => (await moodOf(ours)) === 'pat' });
  await ours.screenshot({ path: join(shots, 'mascot-pat-rejiggie.png') });
  await theirs.screenshot({ path: join(shots, 'mascot-pat-reaggie.png') });
  await ours.mouse.up();
  await expect.poll(() => moodOf(ours)).not.toBe('pat');
  await menu.click();
  await ours.getByRole('button', { name: /Send Jig-chan to sleep/ }).click();
  await expect(mascot).toHaveCount(0);
});

test('a host makes the board larger, marks the room NSFW and restarts it', async ({ browser, baseURL }) => {
  test.setTimeout(90_000);

  const { id, secret } = await makeRoom();
  const contexts = await Promise.all([1, 2].map(() => localContext(browser, baseURL!)));
  const [ours, theirs] = await Promise.all(contexts.map(context => context.newPage()));

  await Promise.all([openHere(ours, id, 'Juno', secret), openThere(theirs, id, 'Vesper')]);
  await drawnThere(theirs);
  await still(ours);

  const before = await boardOf(ours);
  const lay = await pieceAt(ours, 'p-0-0');

  await openTools(ours);
  await tools(ours).getByRole('button', { name: 'Resize the table' }).click();
  await expect(ours.getByTestId('table-handle-left')).toHaveCount(0);
  await expect(ours.getByTestId('table-handle-top')).toHaveCount(0);
  await dragHandle(ours, 'right', 80, 0);
  await expect.poll(async () => (await boardOf(ours)).width).toBeGreaterThan(before.width);
  expect((await boardOf(ours)).height).toBe(before.height);
  expect(await pieceAt(ours, 'p-0-0')).toMatchObject({ boardX: lay.boardX, boardY: lay.boardY });
  await dragHandle(ours, 'bottom', 0, 60);
  await expect.poll(async () => (await boardOf(ours)).height).toBeGreaterThan(before.height);
  await ours.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(ours.getByTestId('table-handle-right')).toHaveCount(0);
  await openTools(ours);
  await tools(ours).getByRole('button', { name: 'Mark as NSFW for good' }).click();
  await expect(tools(ours).getByRole('button', { name: 'Mark as NSFW for good' })).toBeDisabled();
  await expect(lines(ours)).toContainText('changed the board dimensions');
  await ours.keyboard.press('Escape');
  await ours.waitForTimeout(1000);
  await ours.screenshot({ path: join(shots, 'larger-rejiggie.png') });
  await theirs.screenshot({ path: join(shots, 'larger-reaggie.png') });

  const grown = await boardOf(ours);

  await say(ours, 'before the restart');
  await ours.waitForTimeout(11_000);
  await openTools(ours);
  await tools(ours).getByRole('button', { name: 'Restart the room' }).click();
  await expect(ours.getByText('Connection lost')).toBeVisible();
  await expect(ours.getByText('Connection lost')).toHaveCount(0, {
    timeout: 40_000,
  });
  await still(ours);
  expect(await boardOf(ours)).toEqual(grown);
  await expect(lines(ours)).toContainText('before the restart');
  await say(ours, 'and after it');
  await expect(lines(ours)).toContainText('and after it');
});
