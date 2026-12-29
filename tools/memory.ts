import type { CDPSession, Page } from '@playwright/test';
import { setTimeout as sleep } from 'node:timers/promises';
import { seatIn, startBrowser } from './shared/browser.ts';
import { Dice } from './shared/dice.ts';
import { install, type PageParts } from './shared/in-page.ts';
import { optionsOf, someOf } from './shared/options.ts';
import { Results } from './shared/results.ts';
import { makeRoom } from './shared/room.ts';
import { wayTo } from './shared/stage.ts';

const options = optionsOf(
  'Does the same thing over and over, such as going in and out of a room, and looks whether memory comes back each time.',
  {
    minutes: 60,
    loops: 'rooms,play,renderers,popups,line',
    pieces: 1000,
    warm: 5,
    leak: false,
    page: 'dist/checks/page/browser',
    card: false,
  },
  {
    minutes: 'how long it goes on, all loops together',
    loops: 'what it repeats',
    pieces: 'how many pieces lie on the table',
    warm: 'turns that do not count, as caches fill',
    leak: 'leaves something behind on purpose at each turn, to see that it is found',
    page: 'the folder of a development build of the page',
    card: "draw with the computer's graphics card",
  },
);

interface Measured {
  heap: number;
  nodes: number;
  listeners: number;
  documents: number;
  contexts: number;
}

function countContexts() {
  const alive = new Set<WeakRef<object>>();
  const make = HTMLCanvasElement.prototype.getContext;
  const parts = window as unknown as { alive: () => number };

  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...asked: unknown[]) {
    const context = (make as (...given: unknown[]) => RenderingContext | null).apply(this, asked);

    if (context && String(asked[0]).startsWith('webgl') && ![...alive].some(each => each.deref() === context))
      alive.add(new WeakRef(context));

    return context;
  } as typeof make;

  parts.alive = () => {
    for (const each of alive) {
      const context = each.deref() as WebGLRenderingContext | undefined;

      if (!context || context.isContextLost()) alive.delete(each);
    }

    return alive.size;
  };
}

const results = new Results('memory');
const server = options.server;
const [room, other] = [
  await makeRoom(server, { pieces: options.pieces, name: 'memory' }),
  await makeRoom(server, { pieces: 60, name: 'memory too', seed: 2 }),
];
const way = await wayTo(server, options.page);
const dice = new Dice(1);

async function arrive(page: Page, id: string) {
  await page.evaluate(to => void (location.hash = `/${to}`), id);
  await page.waitForFunction(
    () => {
      const table = document.querySelector('rejiggie-tabletop');

      return !!table && !!(window as unknown as PageParts).ng.getComponent(table)?.tabletop.pieces.length;
    },
    undefined,
    { timeout: 60_000 },
  );
  await page.evaluate(install as (most: number) => void, 1000);
  await sleep(500);
}

async function leave(page: Page) {
  await page.evaluate(() => void (location.hash = '/'));
  await page.waitForFunction(() => !document.querySelector('rejiggie-tabletop'));
  await sleep(500);
}

const loops: Record<string, { before?: (page: Page) => Promise<void>; turn: (page: Page) => Promise<void> }> =
  {
    rooms: {
      turn: async page => {
        await arrive(page, room);
        await arrive(page, other);
        await leave(page);
      },
    },
    play: {
      before: page => arrive(page, room),
      turn: async page => {
        for (let times = 0; times < 10; times++) {
          const chances = Array.from({ length: 18 }, () => dice.next());

          await page.evaluate(given => (window as unknown as PageParts).check.drag(given, false), chances);
        }
      },
    },
    renderers: {
      before: page => arrive(page, room),
      turn: async page => {
        for (const choice of ['canvas2d', 'webgl']) {
          await page.evaluate(wanted => {
            const table = (window as unknown as PageParts).ng.getComponent(
              document.querySelector('rejiggie-tabletop')!,
            );

            table.use(wanted);
          }, choice);
          await sleep(800);
        }
      },
    },
    popups: {
      before: page => arrive(page, other),
      turn: async page => {
        for (const button of await page.locator('button[aria-haspopup]:visible').all()) {
          await button.click({ timeout: 2000 }).catch(() => undefined);
          await sleep(150);
          await page.keyboard.press('Escape');
          await page.keyboard.press('Escape');
          await sleep(150);
        }
      },
    },
    line: {
      before: page => arrive(page, room),
      turn: async page => {
        way.line.break();
        await page
          .waitForFunction(
            () => (window as unknown as PageParts).check.standing().isConnected === false,
            undefined,
            { timeout: 20_000 },
          )
          .catch(() => undefined);
        await page.waitForFunction(
          () => (window as unknown as PageParts).check.standing().isConnected,
          undefined,
          { timeout: 60_000 },
        );
        await sleep(500);
      },
    },
  };

async function measure(page: Page, devtools: CDPSession): Promise<Measured> {
  for (let times = 0; times < 3; times++) {
    await devtools.send('HeapProfiler.collectGarbage');
    await sleep(150);
  }

  const { usedSize } = await devtools.send('Runtime.getHeapUsage');
  const { nodes, jsEventListeners, documents } = await devtools.send('Memory.getDOMCounters');

  return {
    heap: Math.round(usedSize / 1024),
    nodes,
    listeners: jsEventListeners,
    documents,
    contexts: await page.evaluate(() => (window as unknown as { alive: () => number }).alive()),
  };
}

/** What it grows by at each turn: the middle of all slopes, so that one odd turn says nothing. */
function growth(values: readonly number[]): number {
  const slopes = values.flatMap((value, at) =>
    values.slice(at + 1).map((next, more) => (next - value) / (more + 1)),
  );

  return slopes.sort((one, two) => one - two)[Math.floor(slopes.length / 2)] ?? 0;
}

const most: Record<keyof Measured, number> = {
  heap: 60,
  nodes: 1,
  listeners: 0.5,
  documents: 0.1,
  contexts: 0.1,
};
const names = someOf('loops', options.loops, loops);
const rows = [];

for (const name of names) {
  const loop = loops[name];

  const browser = await startBrowser({ browser: 'chromium', card: options.card });
  const { context, problems } = await seatIn(browser, '10.80.0.1');

  await context.addInitScript(countContexts);
  await context.addInitScript(() => {
    if (origin !== 'null')
      localStorage.setItem('rejiggie-profile', JSON.stringify({ name: 'Juno', color: '#46baff' }));
  });

  const page = await context.newPage();
  const devtools = await context.newCDPSession(page);
  const measured: Measured[] = [];
  const until = Date.now() + (options.minutes * 60_000) / names.length;

  await page.goto(way.ours);
  await page.locator('button').first().waitFor();
  await loop.before?.(page);

  for (let turn = 0; Date.now() < until || turn < options.warm + 4; turn++) {
    await loop.turn(page);

    if (options.leak)
      await page.evaluate(() => {
        const parts = window as unknown as { left: unknown[] };

        (parts.left ??= []).push(
          document.createElement('div'),
          document.createElement('div'),
          new Array(20_000).fill(0.5),
        );
      });

    const now = await measure(page, devtools);

    results.note({ loop: name, turn, ...now });
    if (turn >= options.warm) measured.push(now);
  }

  const grows = Object.fromEntries(
    Object.keys(most).map(what => [what, growth(measured.map(each => each[what as keyof Measured]))]),
  ) as unknown as Measured;

  for (const [what, limit] of Object.entries(most) as [keyof Measured, number][])
    if (grows[what] > limit)
      results.fault(
        `${name}: ${what} grows by ${grows[what].toFixed(1)}${what === 'heap' ? ' kB' : ''} at each turn`,
      );
  for (const problem of new Set(problems)) results.fault(`${name}: ${problem}`);

  rows.push({
    loop: name,
    turns: measured.length + options.warm,
    'memory first (MB)': (measured[0].heap / 1024).toFixed(1),
    'memory last (MB)': (measured.at(-1)!.heap / 1024).toFixed(1),
    'per turn (kB)': grows.heap.toFixed(1),
    'elements per turn': grows.nodes.toFixed(1),
    'listeners per turn': grows.listeners.toFixed(1),
    'drawing contexts': measured.at(-1)!.contexts,
  });
  results.say(`${name}: ${measured.length + options.warm} turns`);
  await browser.close();
}

results.table('memory', rows);
way.close();
results.end();
