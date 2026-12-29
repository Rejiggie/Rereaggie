import type { Browser, BrowserContextOptions, CDPSession, Page } from '@playwright/test';
import { execFile, execFileSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';
import { gzipSync } from 'node:zlib';
import { busyBots } from './shared/bots.ts';
import { seatIn, startBrowser } from './shared/browser.ts';
import { type CardWork, countCardWork } from './shared/card-work.ts';
import { messageOf } from './shared/compare-boards.ts';
import { Dice } from './shared/dice.ts';
import { circle, fingersOf, mouseOf } from './shared/hands.ts';
import { optionsOf, someOf } from './shared/options.ts';
import { Results, type Row } from './shared/results.ts';
import { makeRoom } from './shared/room.ts';
import { type Way, wayTo } from './shared/stage.ts';
import { type Costs, costsOf, traced } from './shared/where-time-goes.ts';

const options = optionsOf(
  "Opens the same room in our page and in the server's own, does the same things in both, and measures them beside each other.",
  {
    pieces: '1000,10000,65000',
    screens: 'wide,laptop,phone',
    cpu: '1',
    bots: 10,
    seconds: 8,
    times: 1,
    page: 'dist/page',
    also: '',
    only: '',
    canvas: false,
    quality: '',
    why: false,
    card: true,
  },
  {
    pieces: 'how many pieces lie on the table, one room for each',
    screens: 'how large the window is, and whether it is touched',
    cpu: "how many times slower the page's thread is made, one table for each",
    bots: 'how many others carry pieces about',
    seconds: 'how long each thing is done',
    times: 'how often it is all measured; the middle one counts',
    page: 'the folder of the built page',
    also: 'the folder of another build of the page, to measure beside the two',
    only: 'the things to measure, such as "zooming,moving about"; all of them without it',
    canvas: 'draw without WebGL in both pages',
    quality: 'the quality our page draws at: low, high or auto',
    why: 'also follow the browser, and say what the time went to',
    card: "draw with the computer's graphics card (--no-card without)",
  },
);

const screens: Record<string, BrowserContextOptions> = {
  wide: { viewport: { width: 3440, height: 1440 } },
  laptop: { viewport: { width: 1440, height: 900 } },
  tablet: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1.8, hasTouch: true, isMobile: true },
  phone: { viewport: { width: 390, height: 780 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true },
};
const shown = someOf('screens', options.screens, screens);
const wanted = options.only.split(',').filter(Boolean);
const isWanted = (phase: string) => !wanted.length || wanted.some(name => phase.startsWith(name));
const rates = options.cpu.split(',').map(Number);
// Without a graphics card our page would choose by itself not to draw with WebGL.
const wayOfDrawing = options.canvas
  ? { ours: 'canvas2d', theirs: 'cpu' }
  : options.card
    ? undefined
    : { ours: 'webgl', theirs: 'gpu4' };
const longestLoad = 180_000;
const handful = 40;

if (rates.some(rate => !(rate >= 1))) throw new Error('--cpu is some numbers from 1, such as 1,4');

interface Phase {
  fps: number;
  late: number;
  longest: number;
  thread: number;
  processor: number;
  each: number;
  costs?: Costs;
}

interface Measured {
  opened: number;
  page: number;
  tab: number;
  graphics: number;
  card: number | undefined;
  hand: number;
  phases: Record<string, Phase>;
}

const results = new Results('beside');
const way = await wayTo(options.server, options.page);
const pages: Record<string, { way: Way; isTheirs?: boolean }> = {
  ours: { way },
  ...(options.also ? { also: { way: await wayTo(options.server, options.also) } } : {}),
  theirs: { way, isTheirs: true },
};

async function askCard(what: string): Promise<number | undefined> {
  return promisify(execFile)('nvidia-smi', [`--query-gpu=${what}`, '--format=csv,noheader,nounits']).then(
    ({ stdout }) => Number(stdout.split('\n')[0]),
    () => undefined,
  );
}

function memoryOf(pid: number): number {
  const told =
    process.platform === 'win32'
      ? execFileSync('powershell', [
          '-NoProfile',
          '-Command',
          `(Get-Process -Id ${pid}).PrivateMemorySize64 / 1KB`,
        ])
      : execFileSync('ps', ['-o', 'rss=', '-p', `${pid}`]);

  return Math.round(Number(String(told).trim().replace(',', '.')) / 1024);
}

/** How long the graphics card has worked for a process, in milliseconds. Only Windows tells. */
async function cardTimeOf(pid: number): Promise<number> {
  if (process.platform !== 'win32') return NaN;

  const { stdout } = await promisify(execFile)('powershell', [
    '-NoProfile',
    '-Command',
    `(Get-CimInstance Win32_PerfRawData_GPUPerformanceCounters_GPUEngine -Filter "Name like 'pid[_]${pid}[_]%'" | Measure-Object RunningTime -Sum).Sum / 10000`,
  ]);

  return Number(stdout.trim().replace(',', '.'));
}

async function processes(devtools: CDPSession): Promise<{ type: string; id: number; cpuTime: number }[]> {
  return (await devtools.send('SystemInfo.getProcessInfo')).processInfo;
}

async function during(
  page: Page,
  own: CDPSession,
  whole: CDPSession,
  act: () => Promise<void>,
): Promise<Phase> {
  const busy = async () => {
    const { metrics } = await own.send('Performance.getMetrics');

    return metrics.find(({ name }) => name === 'TaskDuration')?.value ?? 0;
  };
  const cpu = async () => (await processes(whole)).reduce((sum, { cpuTime }) => sum + cpuTime, 0);
  const work = () =>
    page.evaluate(
      () => ({ ...(window as unknown as { cardWork?: CardWork }).cardWork }) as Partial<CardWork>,
    );
  const graphics = (await processes(whole)).find(({ type }) => type === 'GPU')?.id;
  const cardTime = async () => (options.why && graphics ? cardTimeOf(graphics) : NaN);
  const cardBefore = await cardTime();
  const [thread, processor, card, startedAt] = [await busy(), await cpu(), await work(), Date.now()];

  await page.evaluate(() => void ((window as unknown as { ticks: number[] }).ticks.length = 0));

  const clockAt = options.why
    ? sleep(options.seconds * 500).then(() => askCard('clocks.sm'))
    : Promise.resolve(undefined);
  const events = options.why ? await traced(whole, act) : void (await act());
  const clock = (await clockAt) ?? 0;
  const ticks = await page.evaluate(() => [...(window as unknown as { ticks: number[] }).ticks]);
  const seconds = (Date.now() - startedAt) / 1000;
  const gaps = ticks.slice(1).map((tick, at) => tick - ticks[at]);
  const sorted = gaps.toSorted((one, two) => one - two);
  const frames = Math.max(1, gaps.length);
  const costs = Object.fromEntries(
    Object.entries(events ? costsOf(events) : {}).map(([what, ms]) => [`${what} (a frame)`, ms / frames]),
  );
  const used = (await cpu()) - processor;
  const cardWorked = (await cardTime()) - cardBefore;
  const {
    draws = 0,
    corners = 0,
    instances = 0,
    fetched = 0,
    sent = 0,
    busy: worked = 0,
    timed = 0,
    width = 0,
    height = 0,
  } = await work();
  const timedNow = timed - (card.timed ?? 0);

  if (cardWorked) costs['whole browser on the card (ms a frame)'] = cardWorked / frames;
  if (draws)
    Object.assign(costs, {
      'canvas (megapixels)': (width * height) / 1e6,
      'graphics card (ms a drawing)': (worked - (card.busy ?? 0)) / Math.max(1, timedNow),
      'graphics card (drawings a frame)': timedNow / frames,
      'graphics card (MHz)': clock,
      'fetched again (megapixels a drawing)': (fetched - (card.fetched ?? 0)) / Math.max(1, timedNow),
      'draw calls (a frame)': (draws - (card.draws ?? 0)) / frames,
      'corners (thousands a frame)': (corners - (card.corners ?? 0)) / frames,
      'pieces and marks drawn (a frame)': (instances - (card.instances ?? 0)) / frames,
      'sent to the card (kB a frame)': (sent - (card.sent ?? 0)) / 1024 / frames,
    });

  return {
    fps: (gaps.length / gaps.reduce((sum, gap) => sum + gap, 0.001)) * 1000,
    late: sorted[Math.floor(sorted.length * 0.95)] ?? 0,
    longest: sorted.at(-1) ?? 0,
    thread: (((await busy()) - thread) * 1000) / frames,
    processor: (used / seconds) * 100,
    each: (used * 1000) / frames,
    costs,
  };
}

async function measure(who: string, room: string, screen: string, rate: number): Promise<Measured> {
  const { way, isTheirs = false } = pages[who];
  const before = await askCard('memory.used');
  const browser: Browser = await startBrowser({ browser: 'chromium', card: options.card });

  try {
    const { context, problems } = await seatIn(browser, '10.82.0.1', screens[screen]);

    await context.addInitScript(
      ({ drawing, quality }) => {
        const ticks: number[] = [];
        const tick = (now: number) => {
          ticks.push(now);
          requestAnimationFrame(tick);
        };

        (window as unknown as { ticks: number[] }).ticks = ticks;
        requestAnimationFrame(tick);
        if (origin === 'null') return;

        localStorage.setItem('help-dismissed', 'yes');
        localStorage.setItem('rejiggie-profile', JSON.stringify({ name: 'Amber', color: '#46baff' }));
        if (drawing) localStorage.setItem('renderer', drawing.theirs);
        localStorage.setItem(
          'rejiggie-settings',
          JSON.stringify({ version: 7, renderer: drawing?.ours, quality: quality || undefined }),
        );
      },
      { drawing: wayOfDrawing, quality: options.quality },
    );
    if (options.why) await context.addInitScript(countCardWork);

    const page = await context.newPage();
    const own = await context.newCDPSession(page);
    const whole = await browser.newBrowserCDPSession();
    const sizes: Promise<number>[] = [];
    let held = 0;
    let isIn = false;

    page.on('websocket', socket => {
      if (!new URL(socket.url()).pathname.endsWith('/ws')) return;

      isIn = false;
      socket.on('framereceived', ({ payload }) => {
        if (/^\{"type":\s*"ready"/.test(String(payload.slice(0, 40)))) isIn = true;
      });
      socket.on('framesent', ({ payload }) => {
        if (typeof payload === 'string') return;
        if (payload[0] === 0x01) held = (payload.length - 3) / 10;
        if (payload[0] === 0x03) held = 0;
      });
    });
    page.on('response', response => {
      if (/\/(assets\/pictures|api)\//.test(response.url())) return;

      sizes.push(response.body().then(sizeOf, () => 0));
    });
    await own.send('Performance.enable');
    await own.send('Emulation.setCPUThrottlingRate', { rate });

    const startedAt = Date.now();

    if (isTheirs) {
      await page.goto(`${way.theirs}${room}/`, { waitUntil: 'domcontentloaded' });
      await page.getByPlaceholder('Enter your name here').fill('Amber');
      await page.getByRole('button', { name: 'Join the room' }).click();
      await page.locator('main canvas').first().waitFor({ timeout: longestLoad });
      // It may open more than one line before it is in, and only the last one counts.
      for (const until = Date.now() + longestLoad; !isIn; await sleep(100))
        if (Date.now() > until) throw new Error(`not in the room in ${longestLoad / 1000} s`);

      await page.waitForFunction(() => !/Loading/.test(document.body.innerText), undefined, {
        timeout: longestLoad,
      });
      // Until its pictures are there the board takes no press.
      await page.locator('main canvas:not(.pointer-events-none)').first().waitFor({ timeout: longestLoad });
    } else {
      await page.goto(`${way.ours}#/${room}`);
      await page.locator('canvas.j-tabletop').waitFor({ timeout: longestLoad });
      await page.waitForFunction(() => !document.querySelector('rejiggie-loading-screen'), undefined, {
        timeout: longestLoad,
      });
    }

    const opened = (Date.now() - startedAt) / 1000;

    await sleep(6000);

    const { width, height } = page.viewportSize()!;
    const { seconds } = options;
    const middle = { x: width * 0.5, y: height * 0.4 };
    const reach = { x: width * 0.12, y: height * 0.12 };
    const hand = screens[screen].hasTouch ? fingersOf(own) : mouseOf(page);
    const dice = new Dice(5);
    const phases: Record<string, Phase> = {};
    const phase = async (name: string, act: () => Promise<void>) => {
      if (isWanted(name)) phases[name] = await during(page, own, whole, act);
    };
    const waitAwhile = () => sleep(seconds * 1000);
    const moveTable = () => hand.moveTable(middle, reach, seconds);
    const take = async (spot: () => { x: number; y: number }, isEnough: () => boolean) => {
      for (let tries = 0; tries < 30; tries++) {
        const at = spot();

        await hand.press(at);
        await hand.move({ x: at.x + 6, y: at.y + 6 });
        await sleep(150 + 50 * rate);
        if (isEnough()) return at;

        await hand.lift(at);
        await sleep(350);
      }

      return undefined;
    };
    const carry = async (at: { x: number; y: number }) => {
      await circle(at, reach, seconds, to => hand.move(to));
      await hand.lift(at);
    };
    const bare = { x: width * 0.62, y: height * 0.86 };
    const drawBox = async (size: number) => {
      await hand.startBox(bare);
      await hand.move({ x: bare.x - 30, y: bare.y - 30 });
      await hand.move({ x: bare.x - size, y: bare.y - size });
      await sleep(100);
    };

    await phase('at rest', waitAwhile);
    await phase('moving about', moveTable);

    const one =
      isWanted('carrying a piece') &&
      (await take(
        () => ({ x: width * (0.3 + 0.4 * dice.next()), y: height * (0.25 + 0.3 * dice.next()) }),
        () => held === 1,
      ));

    if (one) await phase('carrying a piece', () => carry(one));
    else if (isWanted('carrying a piece')) results.fault(`${who}, ${screen}: found no piece to carry`);

    await sleep(500);
    await phase('drawing a box', async () => {
      const far = { x: bare.x - width * 0.25, y: bare.y - height * 0.35 };

      await hand.startBox(bare);
      await circle(far, reach, seconds, to => hand.move(to));
      await hand.lift(far);
    });
    await sleep(500);

    const isMany = isWanted('carrying a handful');
    let size = height * 0.35;
    let many = 0;

    for (let tries = 0; isMany && tries < 12 && !(many > handful * 0.75 && many < handful * 1.25); tries++) {
      if (tries) await hand.lift(bare);
      await sleep(400);
      await drawBox(size);
      await hand.lift({ x: bare.x - size, y: bare.y - size });
      await sleep(300);

      const at = {
        x: bare.x - size * (0.3 + 0.4 * dice.next()),
        y: bare.y - size * (0.7 + 0.25 * dice.next()),
      };

      await hand.press(at);
      await hand.move({ x: at.x + 6, y: at.y + 6 });
      await sleep(150 + 50 * rate);
      many = held;
      if (many > handful * 0.75 && many < handful * 1.25) {
        await phase('carrying a handful', () => carry(at));
        break;
      }
      if (many > 1) size *= Math.sqrt(handful / many);
      else if (!many) size *= 1.1;
    }

    if (isMany && !phases['carrying a handful']) {
      await hand.lift(bare);
      results.fault(`${who}, ${screen}: took ${many} pieces at once, not about ${handful}`);
    }

    await phase('at rest after that', waitAwhile);

    const crowd = [`${options.bots} others playing`, `moving about, ${options.bots} others`];
    const stop = crowd.some(isWanted) && (await busyBots(options.server, room, options.bots));

    if (stop) await sleep(1500);
    await phase(crowd[0], waitAwhile);
    await phase(crowd[1], moveTable);
    if (stop) await stop();
    await phase('zooming', () => hand.zoom(middle, seconds));

    if (isWanted('moving about, closer')) {
      await hand.goCloser(middle);
      await sleep(1000);
      await phase('moving about, closer', moveTable);
    }

    const all = await processes(whole);
    const largest = (type: string) =>
      Math.max(0, ...all.filter(each => each.type === type).map(({ id }) => memoryOf(id)));
    const after = await askCard('memory.used');

    await own.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    await page.screenshot({ path: `${results.folder}/${room}-${screen}-${rate}-${who}.png` });
    for (const problem of new Set(problems)) results.say(`${who}, ${screen}: ${problem}`);

    return {
      opened,
      page: (await Promise.all(sizes)).reduce((sum, size) => sum + size, 0) / 1024,
      tab: largest('renderer'),
      graphics: largest('GPU'),
      card: before === undefined || after === undefined ? undefined : after - before,
      hand: many,
      phases,
    };
  } finally {
    await browser.close();
  }
}

function sizeOf(body: Buffer): number {
  return Math.min(body.length, gzipSync(body).length);
}

interface Middle {
  value: number;
  spread: number;
}

const rounded = (value: number) => Math.round(value * 10) / 10;

function middleOf(all: readonly Measured[], rate: number): Record<string, Middle> {
  const rows = all.map(({ phases, ...rest }) => ({
    'opened (s)': rest.opened,
    'first download (kB)': rest.page,
    'tab (MB)': rest.tab,
    'graphics process (MB)': rest.graphics,
    'card (MB)': rest.card ?? NaN,
    'pieces in the handful': rest.hand,
    ...Object.fromEntries(
      Object.entries(phases).flatMap(([name, phase]) => [
        [`${name}: frames a second`, phase.fps],
        [`${name}: 95th gap (ms)`, phase.late],
        [`${name}: longest gap (ms)`, phase.longest],
        [`${name}: page's thread (ms a frame)`, phase.thread],
        // What slows the page takes processor time itself.
        ...(rate === 1
          ? [
              [`${name}: processor (%)`, phase.processor],
              [`${name}: whole browser (ms a frame)`, phase.each],
            ]
          : []),
        ...Object.entries(phase.costs ?? {}).map(([what, cost]) => [`${name}: ${what}`, cost]),
      ]),
    ),
  })) as Record<string, number>[];

  return Object.fromEntries(
    [...new Set(rows.flatMap(row => Object.keys(row)))].map(key => {
      const values = rows.map(row => row[key] ?? 0).sort((one, two) => one - two);

      return [
        key,
        {
          value: rounded(values[Math.floor(values.length / 2)]),
          spread: rounded(values.at(-1)! - values[0]),
        },
      ];
    }),
  );
}

/** Less than this is chance, not worse. */
const slack = (what: string, value: number) =>
  Math.max(
    value * 0.1,
    /longest|95th/.test(what) ? 10 : /thread|whole browser/.test(what) ? 0.5 : /MB/.test(what) ? 20 : 3,
  );
const isJudged = (what: string) => /opened|download|MB|second|gap|thread|processor|whole browser/.test(what);

for (const pieces of options.pieces.split(',').map(Number)) {
  const room = await makeRoom(options.server, { pieces, name: 'beside' });

  results.say(`room ${room} with ${pieces} pieces`);

  for (const screen of shown)
    for (const rate of rates) {
      const all = Object.fromEntries(Object.keys(pages).map(who => [who, [] as Measured[]]));

      for (let time = 0; time < options.times; time++)
        for (const who of Object.keys(pages)) {
          const one = await measure(who, room, screen, rate).catch(problem => {
            results.fault(`${who}, ${pieces} pieces, ${screen}, not measured: ${messageOf(problem)}`);
          });

          if (one) all[who].push(one);
        }

      if (Object.values(all).some(each => !each.length)) continue;

      const middles = Object.fromEntries(
        Object.entries(all).map(([who, each]) => [who, middleOf(each, rate)]),
      );
      const { ours, also, theirs } = middles;
      const rows = Object.keys({ ...ours, ...also, ...theirs }).map((what): Row => {
        const [a, b] = [ours[what], theirs[what]];
        const chance = Math.max(slack(what, b?.value), a?.spread, b?.spread);
        const isWorse =
          isJudged(what) &&
          (/second/.test(what) ? a?.value < b?.value - chance : a?.value > b?.value + chance);

        if (isWorse)
          results.fault(
            `${pieces} pieces, ${screen}, processor / ${rate}, ${what}: ${a.value}, theirs ${b.value}`,
          );

        return {
          what,
          'our page': a?.value,
          ...(also ? { 'the other build': also[what]?.value } : {}),
          "the server's own": b?.value,
          ...(options.times > 1 ? { 'apart (ours, theirs)': `${a?.spread}, ${b?.spread}` } : {}),
          worse: isWorse ? 'yes' : '',
        };
      });

      results.table(`${pieces}-${screen}-cpu${rate}`, rows);
    }
}

for (const each of new Set(Object.values(pages).map(({ way }) => way))) each.close();
results.end();
