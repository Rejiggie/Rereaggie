import { spawnSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { startBrowser } from './shared/browser.ts';
import { type Compared, compareBoards, messageOf, noticedAfter, within } from './shared/compare-boards.ts';
import { Dice } from './shared/dice.ts';
import { Ledger } from './shared/ledger.ts';
import type { Line } from './shared/line.ts';
import { Onlooker } from './shared/onlooker.ts';
import { optionsOf, someOf } from './shared/options.ts';
import { OurPlayer, type Player, TheirPlayer } from './shared/players.ts';
import { Results } from './shared/results.ts';
import { makeRoom } from './shared/room.ts';
import { wayTo } from './shared/stage.ts';

const options = optionsOf(
  'Plays one room with many players over lines that stall, break and lose data, and looks for what went missing.',
  {
    minutes: 25,
    players: 20,
    theirs: 10,
    pieces: 300,
    seed: 1,
    rest: 90,
    troubles: 'break,cut,stall,lose,slow,desert',
    restarts: 2,
    restart: '',
    page: 'dist/checks/page/browser',
    browser: 'chromium',
    card: false,
  },
  {
    minutes: 'how long it plays',
    players: 'how many players there are',
    theirs: "how many of them play on the server's own page",
    pieces: 'how many pieces lie on the table',
    seed: 'the same number gives the same troubles again',
    rest: 'seconds of play between two comparisons',
    troubles: 'what happens to the lines',
    restarts: 'how often the room stops and starts again in the middle',
    restart: 'a command that starts the server again; without it the room ends as everyone is away',
    page: 'the folder of a development build of the page',
    browser: 'chromium, firefox or webkit',
    card: "draw with the computer's graphics card",
  },
);

/** A room ends by itself a minute after its last player left. */
const roomEndsMs = 66_000;
const longestAct = 60_000;
const perBrowser = 5;
const often: Record<string, number> = { break: 3, cut: 4, stall: 3, lose: 3, slow: 3, desert: 1 };
const weights = Object.fromEntries(
  someOf('troubles', options.troubles, often).map(name => [name, often[name]]),
);

const results = new Results('storm');
const dice = new Dice(options.seed);
const endsAt = Date.now() + options.minutes * 60_000;
const counts: Record<string, number> = {};
const count = (what: string, by = 1) => (counts[what] = (counts[what] ?? 0) + by);

const room = await makeRoom(options.server, { pieces: options.pieces, seed: options.seed });
const onlooker = new Onlooker(options.server, room, 'Amber', '10.77.0.1');

await onlooker.enter();
results.say(`room ${room} with ${onlooker.lumps.length} pieces`);

const ledger = new Ledger(onlooker);
const players: Player[] = [];

const browsers = await Promise.all(
  Array.from({ length: Math.ceil(options.players / perBrowser) }, () => startBrowser(options)),
);

for (let number = 0; number < options.players; number++) {
  const kind = number < options.players - options.theirs ? OurPlayer : TheirPlayer;
  const name = `${kind === OurPlayer ? 'Juno' : 'Vesper'}${number + 1}`;
  const way = await wayTo(options.server, options.page);

  players.push(
    await kind.enter(browsers[number % browsers.length], way, room, name, `10.77.1.${number + 1}`),
  );
}

const ours = players.filter(player => player instanceof OurPlayer);
const theirs = players.filter(player => player instanceof TheirPlayer);

results.say(`${ours.length} players on our page and ${theirs.length} on the server's own are in`);

let desertedAt = 0;

const troubles: Record<string, (line: Line, chance: Dice) => Promise<void>> = {
  break: async line => line.break(),
  cut: async (line, chance) => {
    line.cut();
    await sleep(chance.int(500, 25_000));
  },
  stall: async (line, chance) => {
    line.stall();
    await sleep(chance.int(1000, 40_000));
  },
  lose: (line, chance) => line.lose(chance.int(300, 3000)),
  slow: async (line, chance) => {
    line.slow(chance.int(30, 500), chance.int(0, 400));
    await sleep(chance.int(5000, 30_000));
  },
  desert: async line => {
    desertedAt = Date.now();
    line.desert();
  },
};

async function trouble(player: Player, chance: Dice, until: number) {
  for (;;) {
    await sleep(chance.int(4000, 20_000));

    if (Date.now() > until) return;

    const kind = chance.weighted(weights);

    count(kind);
    results.note({ player: player.name, trouble: kind });
    await troubles[kind](player.way.line, chance);
    player.way.line.mend();
    results.note({ player: player.name, trouble: 'over' });
  }
}

async function play(player: Player, chance: Dice, until: number) {
  while (Date.now() < until) {
    await sleep(chance.int(100, 1500));

    try {
      const act = await within(longestAct, player.act(chance));

      results.note({ player: player.name, ...act });
      count(`${player.isOurs ? 'our' : 'their'} ${act.kind}`);
      if (act.laid) ledger.lay(player.name, act.laid);
      if (act.line && player.isOurs) ledger.say(player.name, act.line);
    } catch (problem) {
      complain(player, `could not play on: ${messageOf(problem)}`);
      if (player.page.isClosed()) return;
    }
  }
}

/** Their server takes about one line a second from somebody who has many to say. */
const allSaidWithin = 40_000;

/** A page waits ten seconds after its return before it says what was lost. */
const toldWithin = 15_000;

async function rest(why: string) {
  for (const { way } of players) way.line.mend();

  await sleep(Math.max(0, desertedAt + noticedAfter - Date.now()));
  for (let waited = 0; waited < allSaidWithin && !ledger.isAllSaid; waited += 500) await sleep(500);

  const { faults, theirs: complaints, seen } = await compareBoards(options.server, room, onlooker, players);

  for (const each of faults) results.fault(`${why}: ${each}`);
  for (const each of complaints) complainOfTheirs(each);
  if (seen.size) await compareLedger(why, seen);

  results.say(
    `${why}: compared; ${ledger.moves} moves (${ledger.checked} checked) and ${ledger.lines} lines so far, ${results.faults.length} faults`,
  );
}

async function compareLedger(why: string, seen: Compared['seen']) {
  const [{ spots, reach }] = seen.values();
  const lost = ledger.lostMoves(spots, reach);

  for (const line of ledger.wrongLines()) results.fault(`${why}: ${line}`);

  for (const player of seen.keys()) {
    const moves = lost.get(player.name) ?? [];
    let since = await player.putBack();

    for (let waited = 0; moves.length > since && waited < toldWithin; waited += 500) {
      await sleep(500);
      since += await player.putBack();
    }

    count('moves the page said were put back', since);

    if (moves.length > since)
      for (const move of moves)
        results.fault(`${why}: ${player.name} lost a move without a word (${since} told): ${move}`);
  }
}

async function restart() {
  results.say('everyone loses the room; it starts again');
  for (const { way } of players) way.line.cut();

  onlooker.leave();

  if (options.restart) spawnSync(options.restart, { shell: true, stdio: 'inherit' });
  else await sleep(roomEndsMs);

  await onlooker.enter();
  for (const { way } of players) way.line.mend();

  count('restarts');
}

function complain(player: Player, text: string) {
  if (player.isOurs) results.fault(`${player.name} ${text}`);
  else complainOfTheirs(`${player.name} ${text}`);
}

function complainOfTheirs(text: string) {
  count("complaints about the server's own page");
  results.say(`(on the server's own page: ${text})`);
}

const restartsAt = Array.from(
  { length: options.restarts },
  (_, at) => Date.now() + ((at + 1) * (endsAt - Date.now())) / (options.restarts + 1),
);

for (let round = 1; Date.now() < endsAt; round++) {
  const isRestart = restartsAt.length > 0 && Date.now() + options.rest * 1000 > restartsAt[0];
  const until = Math.min(endsAt, Date.now() + options.rest * 1000);

  if (isRestart) {
    restartsAt.shift();

    let isOver = false;
    const playing = players.map(async player => {
      const chance = new Dice(dice.int(0, 2 ** 31));

      while (!isOver) await play(player, chance, Date.now() + 3000);
    });

    await sleep(8000);
    await restart();
    await sleep(5000);
    isOver = true;
    await Promise.all(playing);
  } else
    await Promise.all(
      players.flatMap(player => [
        play(player, new Dice(dice.int(0, 2 ** 31)), until),
        trouble(player, new Dice(dice.int(0, 2 ** 31)), until),
      ]),
    );

  await rest(isRestart ? `after restart, round ${round}` : `round ${round}`);

  if (!isRestart && Date.now() < endsAt) {
    const one = dice.pick(players)!;

    count('reloads');
    await one.reload().catch(problem => complain(one, `did not reload: ${messageOf(problem)}`));
  }
}

for (const doing of onlooker.doings) results.note({ room: true, ...doing });
for (const player of ours) for (const doing of player.heard) results.note({ page: player.name, ...doing });
for (const each of ledger.repeats(new Set(ours.map(({ name }) => name)))) results.fault(each);
for (const player of players)
  for (const problem of new Set(player.problems)) complain(player, `page: ${problem}`);

results.table(
  'counts',
  Object.entries({
    ...counts,
    'our moves': ledger.moves,
    'moves checked': ledger.checked,
    'our lines': ledger.lines,
  }).map(([what, times]) => ({ what, times })),
);
await Promise.all(browsers.map(browser => browser.close()));
results.end({ room, options: { ...options, server: undefined }, counts });
