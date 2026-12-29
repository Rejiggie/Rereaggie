import type { Page } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { startBrowser } from './shared/browser.ts';
import { compareBoards, messageOf, within } from './shared/compare-boards.ts';
import { Dice } from './shared/dice.ts';
import type { PageParts } from './shared/in-page.ts';
import { Onlooker } from './shared/onlooker.ts';
import { optionsOf } from './shared/options.ts';
import { OurPlayer, type Player, TheirPlayer } from './shared/players.ts';
import { Results } from './shared/results.ts';
import { makeRoom } from './shared/room.ts';
import { wayTo } from './shared/stage.ts';

const options = optionsOf(
  'Plays short games in which players do odd things in an odd order, with mouse and keys, and compares the boards.',
  {
    minutes: 60,
    seed: 1,
    game: 0,
    only: 0,
    players: 3,
    steps: 30,
    page: 'dist/checks/page/browser',
    browser: 'chromium',
    card: false,
  },
  {
    minutes: 'how long it goes on with new games',
    seed: 'the first game; each next game has the next number',
    game: 'play only this game again',
    only: 'play this game over and over, as long as --minutes says',
    players: "how many players there are, the last of them on the server's own page",
    steps: 'how many odd things each player does in a game',
    page: 'the folder of a development build of the page',
    browser: 'chromium, firefox or webkit',
    card: "draw with the computer's graphics card",
  },
);

const longestStep = 90_000;
const keys = [
  ...[
    'r',
    'f',
    'l',
    'g',
    'h',
    'm',
    'c',
    'p',
    'Escape',
    'Escape',
    'Space',
    'Enter',
    'Tab',
    'Home',
    'End',
    '+',
    '-',
  ],
  ...['Control+z', 'Control+z', 'Control+y', 'Control+a', 'Delete', 'ArrowLeft', 'ArrowUp', '?', '/'],
];
const sizes = [
  { width: 1000, height: 700 },
  { width: 390, height: 780 },
  { width: 780, height: 390 },
  { width: 1600, height: 700 },
];

const results = new Results('sequences');
const endsAt = Date.now() + options.minutes * 60_000;

type Step = (player: OurPlayer, chance: Dice) => Promise<void>;

const spotOn = (page: Page, chance: Dice) => {
  const { width, height } = page.viewportSize()!;

  return { x: width * (0.05 + 0.9 * chance.next()), y: height * (0.05 + 0.9 * chance.next()) };
};

async function hold({ page }: OurPlayer, chance: Dice, meanwhile: () => Promise<unknown>) {
  const { mouse } = page;
  const from = await page.evaluate(at => (window as unknown as PageParts).check.where(at), chance.next());
  const [on, to] = [spotOn(page, chance), spotOn(page, chance)];

  await mouse.move(from.x, from.y);
  await mouse.down();
  await mouse.move(on.x, on.y, { steps: chance.int(2, 8) });
  await meanwhile();
  await mouse.move(to.x, to.y, { steps: chance.int(1, 8) });
  await mouse.up();
}

const steps: Record<string, Step> = {
  drag: (player, chance) => hold(player, chance, () => Promise.resolve()),
  'drag, key': (player, chance) => hold(player, chance, () => player.page.keyboard.press(chance.pick(keys)!)),
  'drag, wheel': (player, chance) =>
    hold(player, chance, () => player.page.mouse.wheel(0, chance.int(-600, 600))),
  'drag, reload': (player, chance) => hold(player, chance, () => player.reload()),
  'drag, line breaks': (player, chance) =>
    hold(player, chance, async () => {
      player.way.line.break();
      await sleep(chance.int(0, 1500));
    }),
  play: async (player, chance) => void (await player.act(chance)),
  key: ({ page }, chance) => page.keyboard.press(chance.pick(keys)!),
  wheel: async ({ page }, chance) => {
    const { x, y } = spotOn(page, chance);

    await page.mouse.move(x, y);
    await page.mouse.wheel(0, chance.int(-900, 900));
  },
  'right drag': async ({ page }, chance) => {
    const [from, to] = [spotOn(page, chance), spotOn(page, chance)];

    await page.mouse.move(from.x, from.y);
    await page.mouse.down({ button: 'right' });
    await page.mouse.move(to.x, to.y, { steps: 4 });
    await page.mouse.up({ button: 'right' });
  },
  'double click': async ({ page }, chance) => {
    const { x, y } = spotOn(page, chance);

    await page.mouse.dblclick(x, y);
  },
  button: async ({ page }, chance) => {
    const buttons = await page.locator('button:visible, [role=menuitem]:visible, [role=tab]:visible').all();

    await chance
      .pick(buttons)
      ?.click({ timeout: 1500 })
      .catch(() => undefined);
  },
  reload: player => player.reload(),
  'back and forth': async ({ page }) => {
    await page.goBack({ timeout: 5000 }).catch(() => undefined);
    await sleep(300);
    await page.goForward({ timeout: 5000 }).catch(() => undefined);
  },
  size: ({ page }, chance) => page.setViewportSize(chance.pick(sizes)!),
  'second tab': async ({ page }, chance) => {
    const other = await page.context().newPage();

    await other.goto(page.url());
    await sleep(chance.int(200, 3000));
    await other.close();
  },
  'line away': async ({ way }, chance) => {
    way.line.cut();
    setTimeout(() => way.line.mend(), chance.int(300, 9000));
  },
};
const leadingOut = new Set(['button', 'double click', 'key', 'drag, key']);
const weights: Record<string, number> = {
  drag: 6,
  'drag, key': 3,
  'drag, wheel': 1,
  'drag, reload': 1,
  'drag, line breaks': 1,
  play: 5,
  key: 5,
  wheel: 2,
  'right drag': 1,
  'double click': 2,
  button: 4,
  reload: 1,
  'back and forth': 1,
  size: 1,
  'second tab': 1,
  'line away': 2,
};

async function game(number: number, name: string): Promise<string[]> {
  const dice = new Dice(number);
  const says = (often: number) => (dice.next() < often ? 'yes' : 'no');
  const rules = {
    rotation: says(0.4),
    flipping: 'no',
    nolock: says(0.2),
    norect: says(0.1),
    sticky: says(0.2),
  };
  const room = await makeRoom(options.server, { pieces: dice.int(12, 120), seed: number, fields: rules });
  const onlooker = new Onlooker(options.server, room, 'Amber', '10.78.0.1');
  const browser = await startBrowser(options);
  const players: Player[] = [];
  const told: string[] = [];

  try {
    await onlooker.enter();

    for (let at = 1; at <= options.players; at++) {
      const isTheirs = at > 1 && at === options.players;
      const way = await wayTo(options.server, options.page);
      const [kind, name] = isTheirs
        ? ([TheirPlayer, 'Vesper'] as const)
        : ([OurPlayer, `Juno${at}`] as const);

      players.push(await kind.enter(browser, way, room, name, `10.78.${number % 250}.${at}`));
    }

    await Promise.all(
      players.map(async player => {
        const chance = new Dice(dice.int(0, 2 ** 31));
        let before = '';

        for (let left = options.steps; left > 0; left--) {
          const kind = player instanceof OurPlayer ? chance.weighted(weights) : 'play';

          results.note({ game: number, player: player.name, step: kind });

          try {
            await within<unknown>(
              longestStep,
              player instanceof OurPlayer ? steps[kind](player, chance) : player.act(chance),
            );
            if (player instanceof OurPlayer && !(await player.isInRoom())) await player.comeBack();
          } catch (problem) {
            // What was pressed before this step can lead out of the room.
            const hasLeft =
              leadingOut.has(before) &&
              player instanceof OurPlayer &&
              !(await player.isInRoom().catch(() => true));

            if (hasLeft)
              await player.comeBack().catch(back => told.push(`${player.name}: ${messageOf(back)}`));
            else if (player.isOurs) told.push(`${player.name} at "${kind}": ${messageOf(problem)}`);
            if (player.page.isClosed()) return;
          }

          before = kind;
          await sleep(chance.int(0, 400));
        }
      }),
    );

    for (const player of players) {
      player.way.line.mend();
      await player.page.mouse.up();
      if (!player.isOurs) continue;

      for (let times = 0; times < 3; times++) await player.page.keyboard.press('Escape');
    }

    // So can the button or key pressed last.
    await sleep(500);
    for (const player of players)
      if (player instanceof OurPlayer && !(await player.isInRoom()))
        await player.comeBack().catch(back => told.push(`${player.name}: ${messageOf(back)}`));

    const { faults } = await compareBoards(options.server, room, onlooker, players);

    told.push(...faults);
    for (const player of players)
      if (player.isOurs)
        told.push(...[...new Set(player.problems)].map(problem => `${player.name} ${problem}`));

    if (told.length)
      for (const [at, player] of players.entries()) {
        const file = join(results.folder, `${name}-${at + 1}`);

        if (player instanceof OurPlayer) writeFileSync(`${file}.txt`, await player.log());
        await player.page.screenshot({ path: `${file}.png` }).catch(() => undefined);
      }
  } finally {
    onlooker.leave();
    await browser.close();
    for (const { way } of players) way.close();
  }

  return told;
}

let played = 0;

for (let next = options.game || options.seed; played === 0 || Date.now() < endsAt; next++) {
  const number = options.only || next;
  const name = options.only ? `${number}-${played + 1}` : `${number}`;
  const told = await game(number, name).catch(problem => [`the game broke off: ${messageOf(problem)}`]);

  played++;
  for (const each of told) results.fault(`game ${name}: ${each}`);
  results.say(`game ${name}: ${told.length || 'no'} faults`);
  if (options.game) break;
}

results.end({ played });
