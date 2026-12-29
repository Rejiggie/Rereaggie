import { type ChildProcess, fork } from 'node:child_process';
import { once } from 'node:events';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { pageFolder } from '../program/src/address.ts';
import { seatIn, startBrowser } from './shared/browser.ts';
import { compareBoards, messageOf, noticedAfter, within } from './shared/compare-boards.ts';
import { Dice } from './shared/dice.ts';
import { Ledger } from './shared/ledger.ts';
import { Onlooker } from './shared/onlooker.ts';
import { optionsOf } from './shared/options.ts';
import { OurPlayer } from './shared/players.ts';
import { Results } from './shared/results.ts';
import { makeRoom } from './shared/room.ts';
import { freePort, lineTo, type Way } from './shared/stage.ts';

const options = optionsOf(
  'Leaves the program open for hours with two rooms in it, while the computer sleeps, wakes and changes networks.',
  {
    minutes: 120,
    every: 60,
    asleep: 45,
    seed: 1,
    pieces: 200,
    page: 'dist/checks/page/browser',
    browser: 'chromium',
    card: false,
  },
  {
    minutes: 'how long it stays open',
    every: 'seconds of play between two things that happen to the computer',
    asleep: 'how many seconds it sleeps each time',
    seed: 'the same number gives the same troubles again',
    pieces: 'how many pieces lie on each table',
    page: 'the folder of a development build of the page',
    browser: 'chromium, firefox or webkit',
    card: "draw with the computer's graphics card",
  },
);

interface Told {
  memory: number;
  sockets: number;
}

const results = new Results('program');
const dice = new Dice(options.seed);
const endsAt = Date.now() + options.minutes * 60_000;
const project = join(import.meta.dirname, '..');
const line = lineTo(options.server);
const { port: linePort } = await line.listen();
const port = await freePort();
const program: ChildProcess = fork(
  join(project, 'program/src/program.ts'),
  ['--server', `http://localhost:${linePort}`, '--page', resolve(project, options.page), '--port', `${port}`],
  { execArgv: ['--expose-gc', '--import', new URL('shared/sleeper.ts', import.meta.url).href], silent: true },
);
const way: Way = {
  line,
  ours: `http://localhost:${port}${pageFolder}`,
  theirs: '',
  close: () => line.close(),
};

program.stderr?.on('data', text => results.fault(`the program wrote: ${String(text).slice(0, 300)}`));
await once(program.stdout!, 'data');

async function ask(sleepMs = 0): Promise<Told> {
  const answer = once(program, 'message') as Promise<[Told]>;

  program.send({ sleep: sleepMs });

  return (await answer)[0];
}

const browser = await startBrowser(options);
const seat = await seatIn(browser, '10.83.0.1');
const tables: { room: string; onlooker: Onlooker; player: OurPlayer; ledger: Ledger }[] = [];

for (const [at, name] of ['program', 'program too'].entries()) {
  const room = await makeRoom(options.server, { pieces: options.pieces, name, seed: at + 1 });
  const onlooker = new Onlooker(options.server, room, 'Amber', `10.83.1.${at + 1}`);

  await onlooker.enter();

  const player = await OurPlayer.enter(browser, way, room, 'Juno', '', seat);

  tables.push({ room, onlooker, player, ledger: new Ledger(onlooker) });
}

const happenings: Record<string, () => Promise<unknown>> = {
  sleep: async () => {
    if (options.browser !== 'chromium') {
      await ask(options.asleep * 1000);

      return;
    }

    const freeze = async (state: 'frozen' | 'active') => {
      for (const { player } of tables) {
        const devtools = await seat.context.newCDPSession(player.page);

        await devtools.send('Page.setWebLifecycleState', { state });
        await devtools.detach();
      }
    };

    await freeze('frozen');
    line.desert();
    await ask(options.asleep * 1000);
    await freeze('active');
  },
  'another network': async () => line.desert(),
  'no network': async () => {
    line.cut();
    await sleep(dice.int(2000, 20_000));
    line.mend();
  },
  nothing: async () => undefined,
};
const rows = [];
const first = await ask();

while (Date.now() < endsAt) {
  const until = Math.min(endsAt, Date.now() + options.every * 1000);
  const happening = dice.weighted({ sleep: 3, 'another network': 3, 'no network': 2, nothing: 1 });
  let isOver = false;
  const playing = tables.map(async ({ player, ledger }) => {
    const chance = new Dice(dice.int(0, 2 ** 31));

    while (!isOver) {
      await sleep(chance.int(200, 1500));

      const act = await within(180_000, player.act(chance)).catch(problem =>
        results.fault(`${player.name} could not play on: ${messageOf(problem)}`),
      );

      if (act?.laid) ledger.lay(player.name, act.laid);
      if (act?.line) ledger.say(player.name, act.line);
    }
  });

  await sleep((until - Date.now()) * 0.6);

  const happenedAt = Date.now();

  await happenings[happening]();

  const backAfter = await Promise.all(
    tables.map(async ({ player }) => {
      const openedAt = Date.now();

      while (!(await player.standing()).isConnected && Date.now() - openedAt < 90_000) await sleep(250);

      return (Date.now() - openedAt) / 1000;
    }),
  );

  await sleep(Math.max(happening === 'nothing' ? 3000 : noticedAfter, until - Date.now()));
  isOver = true;
  await Promise.all(playing);

  for (const { room, onlooker, player, ledger } of tables) {
    const { faults, seen } = await compareBoards(options.server, room, onlooker, [player]);
    const now = seen.get(player);

    for (const each of faults) results.fault(`after ${happening}: ${each}`);
    if (!now) continue;

    const lost = ledger.lostMoves(now.spots, now.reach).get(player.name) ?? [];
    const told = await player.putBack();

    for (const each of ledger.wrongLines()) results.fault(`after ${happening}: ${each}`);
    if (lost.length > told)
      for (const each of lost) results.fault(`after ${happening}, ${told} told: ${each}`);
  }

  const { memory, sockets } = await ask();

  rows.push({
    happened: happening,
    'seconds away': ((Date.now() - happenedAt) / 1000).toFixed(0),
    'back after (s)': backAfter.map(seconds => seconds.toFixed(1)).join(', '),
    'memory of the program (MB)': (memory / 2 ** 20).toFixed(1),
    sockets,
  });
  results.say(`${happening}: back after ${backAfter.map(seconds => seconds.toFixed(1)).join(' and ')} s`);
}

for (const problem of new Set(seat.problems)) results.fault(`page: ${problem}`);

await browser.close();
for (const { onlooker } of tables) onlooker.leave();
await sleep(6000);

const last = await ask();

if (last.sockets > 2)
  results.fault(`${last.sockets} connections stay open in the program after its pages are closed`);
if (last.memory - first.memory > 8 * 2 ** 20)
  results.fault(`the program grew from ${first.memory >> 20} to ${last.memory >> 20} MB`);

results.table('program', rows);
program.kill();
way.close();
results.end({ first, last });
