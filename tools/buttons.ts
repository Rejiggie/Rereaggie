import type { Browser, BrowserContextOptions, ElementHandle, Page } from '@playwright/test';
import { setTimeout as sleep } from 'node:timers/promises';
import { startBrowser, seatIn } from './shared/browser.ts';
import { messageOf, within } from './shared/compare-boards.ts';
import { Dice } from './shared/dice.ts';
import { Onlooker } from './shared/onlooker.ts';
import { optionsOf, someOf } from './shared/options.ts';
import { picture } from './shared/picture.ts';
import { Results } from './shared/results.ts';
import { makeOwnRoom, makeRoom } from './shared/room.ts';
import { solve } from './shared/solve.ts';
import { wayTo } from './shared/stage.ts';

const options = optionsOf(
  'Presses every button, link, switch and field it can find, one after the other, with a mouse, a finger and the keyboard.',
  {
    minutes: 60,
    with: 'mouse,touch,keys',
    on: 'lobby,new,studio,account,puzzles,bingo,rules,comics,room,host,social,gamer,alone,solved',
    deep: 3,
    alike: 3,
    seed: 1,
    page: 'dist/checks/page/browser',
    browser: 'chromium',
    card: false,
  },
  {
    minutes: 'how long it goes on at most',
    with: 'what it presses with',
    on: 'where it starts',
    deep: 'how many presses it goes away from the start',
    alike: 'how many of a row of controls that look the same it presses',
    seed: 'the order in which it presses',
    page: 'the folder of a build of the page',
    browser: 'chromium, firefox or webkit',
    card: "draw with the computer's graphics card",
  },
);

const ways: Record<string, BrowserContextOptions> = {
  mouse: { viewport: { width: 1366, height: 768 } },
  touch: { viewport: { width: 390, height: 780 }, hasTouch: true },
  tablet: { viewport: { width: 1000, height: 700 }, hasTouch: true },
  keys: { viewport: { width: 1366, height: 768 } },
};
const inputs = someOf('with', options.with, ways);
const longestPress = 30_000;
const slowPress = 1500;

const controls =
  'button, a[href], input, textarea, select, summary, [role=button], [role=menuitem], [role=menuitemcheckbox], [role=menuitemradio], [role=tab], [role=switch], [role=checkbox], [role=radio], [role=option], [role=combobox], [role=slider], [tabindex="0"]';

interface Control {
  name: string;
  at: number;

  /** What it shares with the many that look like it, such as the emotes of a picker. */
  kind?: string;
}

interface Found {
  controls: Control[];
  isWide: number;
}

function look(selector: string): Found {
  const isShown = (element: Element) => {
    const { width, height, left, top, right, bottom } = element.getBoundingClientRect();

    if (width < 2 || height < 2 || right < 1 || bottom < 1 || left > innerWidth - 1 || top > innerHeight - 1)
      return false;

    const x = Math.min(Math.max((left + right) / 2, 1), innerWidth - 2);
    const y = Math.min(Math.max((top + bottom) / 2, 1), innerHeight - 2);
    const over = document.elementFromPoint(x, y);

    return !!over && (element.contains(over) || over.contains(element));
  };
  const nameOf = (element: Element) => {
    const label = element.getAttribute('aria-label') ?? element.getAttribute('placeholder') ?? '';
    const by = element.getAttribute('aria-labelledby')?.split(' ') ?? [];
    const named = by.map(id => document.getElementById(id)?.textContent?.trim() ?? '').join(' ');
    const text =
      label || named || element.textContent?.trim() || element.closest('label')?.textContent?.trim() || '';
    const role =
      element.getAttribute('role') ?? element.getAttribute('type') ?? element.tagName.toLowerCase();

    return `${role} "${text.replace(/\s+/g, ' ').replace(/\d+/g, '#').slice(0, 50)}"`;
  };

  const shown = [...document.querySelectorAll(selector)].flatMap((element, at) =>
    element.matches(':disabled, [aria-disabled=true], [tabindex="-1"][aria-hidden=true]') || !isShown(element)
      ? []
      : [{ name: nameOf(element), at, look: `${element.localName} ${element.className}` }],
  );
  const alike = (look: string) => shown.filter(control => control.look === look).length;

  return {
    controls: shown.map(({ name, at, look }) => ({ name, at, ...(alike(look) > 16 ? { kind: look } : {}) })),
    isWide: document.documentElement.scrollWidth - innerWidth,
  };
}

const results = new Results('buttons');
const endsAt = Date.now() + options.minutes * 60_000;
const dice = new Dice(options.seed);
const pressed: Record<string, number> = {};
const known = new Set<string>();
let doing = '';

function fault(text: string) {
  if (known.has(text)) return;

  known.add(text);
  results.fault(text);
}

interface Start {
  at: string;

  /** Done before the first press. What the browser keeps of it is there at every next one. */
  once?: (page: Page) => Promise<string | void>;

  /** Done at every opening. */
  first?: (page: Page) => Promise<void>;
}

const starts: Record<string, Start> = {
  lobby: { at: '#/' },
  new: { at: '#/#new' },
  studio: { at: '#/#new', first: openStudio },
  account: { at: '#/account' },
  puzzles: { at: '#/puzzles' },
  bingo: { at: '#/bingo' },
  rules: { at: '#/rules' },
  comics: { at: '#/lorecomics' },
  room: { at: '#/' },
  host: { at: '#/' },
  social: { at: '#/', once: page => choosePanels(page, 'Social') },
  gamer: { at: '#/', once: page => choosePanels(page, 'Gamer') },
  alone: { at: '#/#new', once: playAlone },
  solved: { at: '#/' },
};
const places = someOf('on', options.on, starts);
const fields = { juke: 'yes', jukemusic: 'yes', jigchan: 'yes', scores: 'yes', votekick: 'yes' };
const plain = await makeRoom(options.server, { pieces: 60, name: 'buttons' });
const own = await makeOwnRoom(options.server, { pieces: 60, name: 'buttons', fields });
const solved = await makeRoom(options.server, { pieces: 24, name: 'buttons', fields });

if (places.includes('solved')) await solve(options.server, solved);

starts['room'].at += plain;
starts['solved'].at += solved;
for (const start of ['host', 'social', 'gamer']) starts[start].at += own.id;

const others = [plain, own.id, solved].map(
  (room, at) => new Onlooker(options.server, room, 'Vesper', `10.79.1.${at + 1}`),
);

for (const other of others) await other.enter();

const way = await wayTo(options.server, options.page);

async function addPicture(page: Page) {
  await page
    .locator('rejiggie-puzzle-picker input[type=file]')
    .setInputFiles({ name: 'lake.png', mimeType: 'image/png', buffer: picture(800, 450) });
  await page.getByLabel('Pieces', { exact: true }).fill('24');
  await page.keyboard.press('Tab');
}

async function openStudio(page: Page) {
  await addPicture(page);
  await page.getByRole('button', { name: 'Open the board studio' }).click();
  await page.waitForURL(/#\/new\/studio$/);
}

async function playAlone(page: Page) {
  await addPicture(page);
  await page.getByRole('switch', { name: 'Play alone' }).click();
  await page.getByRole('button', { name: 'Create room' }).click();
  await page.waitForURL(/#\/solo~\w+$/);
  await sleep(2000);

  return new URL(page.url()).hash;
}

async function choosePanels(page: Page, mode: string) {
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByRole('menuitem', { name: 'User settings' }).click();
  await page.getByRole('button', { name: 'Arrange panels' }).click();

  const toolbar = page.getByRole('toolbar', { name: 'Arrange panels' });

  await toolbar.getByRole('button', { name: mode, exact: true }).click();
  await toolbar.getByRole('button', { name: 'Done' }).click();
  await sleep(1000);
}

type Kept = BrowserContextOptions['storageState'];

async function open(browser: Browser, start: string, input: string, storageState?: Kept) {
  const seat = await seatIn(browser, '10.79.0.1', { ...ways[input], storageState });
  const { context, problems } = seat;

  await context.addInitScript(
    ([room, secret]) => {
      if (origin === 'null') return;
      if (!localStorage.getItem('rejiggie-profile'))
        localStorage.setItem('rejiggie-profile', JSON.stringify({ name: 'Juno', color: '#46baff' }));
      if (!localStorage.getItem('rejiggie-reaggie-secrets'))
        localStorage.setItem('rejiggie-reaggie-secrets', JSON.stringify({ [room]: secret }));
    },
    [own.id, own.secret],
  );

  const page = await context.newPage();
  const line = { sent: 0 };

  page.on('dialog', dialog => void dialog.dismiss().catch(() => undefined));
  page.on('websocket', socket => socket.on('framesent', () => line.sent++));
  await page.goto(way.ours + starts[start].at);
  await page.locator(controls).filter({ visible: true }).first().waitFor({ timeout: 40_000 });
  await calm(page);
  await starts[start].first?.(page);
  await calm(page);

  return { context, problems, page, line };
}

/** What the page shows apart from the board, without its numbers, for clocks go on by themselves. */
const shownOn = (page: Page) =>
  page.evaluate(() => `${location.href} ${document.body.innerHTML.replace(/\d+/g, '')}`);

async function calm(page: Page): Promise<Found> {
  let before = '';

  for (let times = 0; ; times++) {
    await sleep(200);

    const found = await within(10_000, page.evaluate(look, controls));
    const now = JSON.stringify(found.controls);

    if (now === before || times === 12) return found;

    before = now;
  }
}

/** An open list keeps the keyboard itself and walks its options with the arrows. */
async function walkTo(page: Page, option: ElementHandle): Promise<boolean> {
  const count = await page.locator('[role=option]').count();

  for (const way of ['ArrowDown', 'ArrowUp'])
    for (let step = 0; step <= count; step++) {
      if ((await option.getAttribute('data-p-focused')) === 'true') return true;

      await page.keyboard.press(way);
      await sleep(30);
    }

  return false;
}

async function press(page: Page, name: string, nth: number, input: string): Promise<boolean> {
  const { controls: all } = await calm(page);
  const control = all.filter(each => each.name === name)[nth];

  if (!control) return false;

  const element = await page.locator(controls).nth(control.at).elementHandle({ timeout: 5000 });

  if (!element) return false;
  // The switch on the way here can have turned this part off.
  if (await element.evaluate(each => !!each.closest('[inert]'))) return true;

  if (/^(text|textarea|search|number|email|password|url) /.test(name)) {
    await element.click({ timeout: 5000 });
    await page.keyboard.type(/number/.test(name) ? '7' : 'Vesper & <b>Hazel</b>');
    await page.keyboard.press('Tab');
  } else if (/^(file|color|date|datetime-local|time) /.test(name)) return true;
  else if (ways[input].hasTouch) await element.tap({ timeout: 5000 });
  else if (input === 'keys' && name.startsWith('option ')) {
    if (await walkTo(page, element)) await page.keyboard.press('Enter');
    else fault(`${doing}: can't be reached with the keyboard`);
  } else if (input === 'keys') {
    // The arrow of a list is for the mouse; its field is the one that has the keyboard.
    if (name.startsWith('button "dropdown trigger"')) return true;

    await element.focus();
    if (!(await element.evaluate(each => each.contains(document.activeElement))))
      fault(`${doing}: can't be reached with the keyboard`);

    await page.keyboard.press(/^(a|option|menuitem\w*) /.test(name) ? 'Enter' : 'Space');
  } else await element.click({ timeout: 5000 });

  return true;
}

interface Step {
  name: string;
  nth: number;
}

async function explore(browser: Browser, start: string, input: string) {
  const seen = new Set<string>();
  const still = new Set<string>();
  const waiting: Step[][][] = Array.from({ length: options.deep + 1 }, () => []);
  const kinds = new Map<string, number>();
  const place = `${start} with ${input}`;
  const countOf = new Map<string, number>();

  const learn = (found: Found, path: readonly Step[], before: ReadonlySet<string>) => {
    countOf.clear();

    for (const { name, kind } of found.controls) {
      const nth = countOf.get(name) ?? 0;
      const key = `${name} ${nth}`;

      countOf.set(name, nth + 1);

      if (nth >= options.alike || seen.has(key) || before.has(key)) continue;

      if (kind) {
        if ((kinds.get(kind) ?? 0) >= options.alike) continue;

        kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
      }

      const same = waiting[path.length];

      seen.add(key);
      same.splice(dice.int(0, same.length), 0, [...path, { name, nth }]);
    }
  };

  let kept: Kept;
  let { context, page, problems, line } = await open(browser, start, input);
  const { once } = starts[start];

  if (once) {
    starts[start].at = (await once(page)) ?? starts[start].at;
    kept = await context.storageState({ indexedDB: true });
    await context.close();
    ({ context, page, problems, line } = await open(browser, start, input, kept));
  }

  learn(await calm(page), [], new Set());

  for (;;) {
    const path = Date.now() < endsAt ? waiting.find(same => same.length)?.pop() : undefined;

    if (!path) break;

    const last = path.at(-1)!;
    const words = `${place}: ${path.map(({ name, nth }) => (nth ? `${name} (${nth + 1})` : name)).join(' > ')}`;

    doing = words;

    try {
      await within(
        longestPress * path.length + 60_000,
        (async () => {
          for (const step of path) {
            const isLast = step === last;
            const before = isLast ? await shownOn(page) : '';
            const { sent } = line;
            const startedAt = Date.now();

            if (!(await press(page, step.name, step.nth, input))) {
              results.note({ place, gone: words });

              return;
            }

            if (!isLast) continue;

            await within(
              longestPress,
              page.evaluate(() => new Promise(done => requestAnimationFrame(done))),
            );
            if (Date.now() - startedAt > slowPress) results.note({ slow: words, ms: Date.now() - startedAt });

            const after = await calm(page);

            pressed[place] = (pressed[place] ?? 0) + 1;
            results.note({ place, pressed: words });
            if (line.sent === sent && (await shownOn(page)) === before) still.add(step.name);
            if (after.isWide > 1) fault(`${words}: the page became ${after.isWide} px wider than the window`);
            if (path.length < options.deep) learn(after, path, new Set());

            if (input === 'keys') {
              // Tab on the last control of a page goes to the browser itself.
              const wasThere = await page.evaluate(() => document.hasFocus());

              await page.keyboard.press('Escape');
              await sleep(300);
              if (wasThere && !(await page.evaluate(() => document.hasFocus())))
                fault(`${words}: after Escape the page has lost the keyboard`);
            }
          }
        })(),
      );
    } catch (problem) {
      const text = messageOf(problem);

      if (/no answer/.test(text)) fault(`${words}: the page answers no more`);
      else results.note({ place, missed: words, why: text });
    }

    for (const problem of new Set(problems)) fault(`${words}: ${problem}`);

    await context.close().catch(() => undefined);
    ({ context, page, problems, line } = await open(browser, start, input, kept));
  }

  await context.close();
  results.say(`${place}: ${pressed[place] ?? 0} of ${seen.size} pressed, ${waiting.flat().length} left`);
  if (still.size) results.say(`${place}: nothing to see beside the board after ${[...still].join(', ')}`);
}

for (const start of places)
  for (const input of inputs) {
    if (Date.now() > endsAt) break;

    const browser = await startBrowser(options);

    await explore(browser, start, input).catch(problem =>
      results.fault(`${start} with ${input}: ${messageOf(problem)}`),
    );
    await browser.close();
  }

for (const other of others) other.leave();
way.close();
results.end({ pressed });
