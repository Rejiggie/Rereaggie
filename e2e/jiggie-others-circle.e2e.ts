import { Browser, Page, expect, test } from '@playwright/test';
import { closeAll, isLocal, localContext, makeRoom, openHere } from './jiggie-server';
import { pieceAt, settled } from './board';

interface Spot {
  x: number;
  y: number;
}

interface Watching {
  seen: Spot[];
  dropped: number;
}

test.skip(!isLocal, 'Needs a local Reaggie server: set REAGGIE_LOCAL to its origin.');

test.afterEach(({ browser }) => closeAll(browser));

const watch = (page: Page, id: string) =>
  page.evaluate(id => {
    const debug = window as unknown as Watching & {
      ng: {
        getComponent(el: Element): {
          tabletop: { pieces: (Spot & { id: string })[]; room: { onDrops(told: () => void): unknown } };
        };
      };
    };
    const { tabletop } = debug.ng.getComponent(document.querySelector('rejiggie-tabletop')!);
    const piece = tabletop.pieces.find(one => one.id === id)!;
    const seen: Spot[] = [];
    const look = () => {
      seen.push({ x: piece.x, y: piece.y });
      requestAnimationFrame(look);
    };

    debug.seen = seen;
    debug.dropped = -1;
    tabletop.room.onDrops(() => (debug.dropped = seen.push({ x: piece.x, y: piece.y }) - 1));
    look();
  }, id);

const watched = (page: Page) =>
  page.evaluate(() => {
    const { seen, dropped } = window as unknown as Watching;

    return { seen, dropped };
  });

const circle = (page: Page, from: Spot, radius: number, turns: number, seconds: number, throws = false) =>
  page.evaluate(
    ({ from, radius, turns, seconds, throws }) =>
      new Promise<Spot>(done => {
        const target = document.elementFromPoint(from.x, from.y)!;
        const begun = performance.now();
        const step = () => {
          const part = Math.min(1, (performance.now() - begun) / 1000 / seconds);
          const angle = part * seconds * turns * 2 * Math.PI;
          const clientX = from.x - radius + radius * Math.cos(angle);
          const clientY = from.y + radius * Math.sin(angle);

          const send = (type: string, button: number, buttons: number) =>
            target.dispatchEvent(
              new PointerEvent(type, {
                bubbles: true,
                pointerId: 1,
                pointerType: 'mouse',
                isPrimary: true,
                button,
                buttons,
                clientX,
                clientY,
              }),
            );

          send('pointermove', -1, 1);

          if (part < 1) {
            requestAnimationFrame(step);

            return;
          }

          if (throws) send('pointerup', 0, 0);
          done({ x: clientX, y: clientY });
        };

        requestAnimationFrame(step);
      }),
    { from, radius, turns, seconds, throws },
  );

async function holdingBeside(browser: Browser, baseURL: string) {
  const { id } = await makeRoom();
  const [page, other] = [
    await (await localContext(browser, baseURL)).newPage(),
    await (await localContext(browser, baseURL)).newPage(),
  ];

  await openHere(page, id, 'Juno');
  await openHere(other, id, 'Vesper');
  await Promise.all([settled(page), settled(other)]);

  const { width, height } = page.viewportSize()!;
  const middle = { x: width / 2 + 100, y: height / 2 };
  const piece = await pieceAt(page);

  await page.mouse.move(piece.x, piece.y);
  await page.mouse.down();
  await page.mouse.move(middle.x, middle.y, { steps: 5 });
  await other.waitForTimeout(600);
  await watch(other, piece.id);

  return { page, other, middle, id: piece.id };
}

const isDropped = (page: Page) =>
  expect.poll(async () => (await watched(page)).dropped, { timeout: 5000 }).toBeGreaterThan(0);

test("somebody else's quick circle with a piece is round, and ends where it was dropped", async ({
  browser,
  baseURL,
}) => {
  const { page, other, middle, id } = await holdingBeside(browser, baseURL!);
  const end = await circle(page, middle, 100, 2, 1.5);

  await page.mouse.move(end.x, end.y);
  await page.waitForTimeout(100);
  await page.mouse.up();
  await isDropped(other);

  const { seen, dropped } = await watched(other);
  const during = seen.slice(0, dropped);
  const [xs, ys] = [during.map(({ x }) => x), during.map(({ y }) => y)];
  const across = Math.max(...xs) - Math.min(...xs);
  const center = { x: (Math.max(...xs) + Math.min(...xs)) / 2, y: (Math.max(...ys) + Math.min(...ys)) / 2 };
  const round = during
    .filter(({ x, y }) => Math.hypot(x - seen[0].x, y - seen[0].y) > across / 10)
    .map(({ x, y }) => Math.hypot(x - center.x, y - center.y) / (across / 2))
    .sort((a, b) => a - b);

  expect(round.length).toBeGreaterThan(20);
  expect(round[Math.floor(round.length / 10)]).toBeGreaterThan(0.75);
  expect(new Set(during.map(({ x, y }) => `${x},${y}`)).size).toBeGreaterThan(during.length / 2);

  const [here, there] = [await pieceAt(page, id), await pieceAt(other, id)];

  expect(Math.hypot(there.boardX - here.boardX, there.boardY - here.boardY)).toBeLessThan(0.5);
  expect(Math.hypot(seen[dropped].x - there.boardX, seen[dropped].y - there.boardY)).toBeLessThan(0.5);
});

test('a piece let go in full swing glides on, and comes to rest at the same spot for both', async ({
  browser,
  baseURL,
}) => {
  const { page, other, middle, id } = await holdingBeside(browser, baseURL!);
  const hand = await circle(page, middle, 100, 2, 1, true);

  await isDropped(other);
  await expect
    .poll(async () => {
      const [here, there] = [await pieceAt(page, id), await pieceAt(other, id)];

      return Math.hypot(there.boardX - here.boardX, there.boardY - here.boardY);
    })
    .toBeLessThan(0.5);

  const { x, y } = await pieceAt(page, id);

  expect(Math.hypot(x - hand.x, y - hand.y)).toBeGreaterThan(20);
});
