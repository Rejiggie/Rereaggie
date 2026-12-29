import { setTimeout as sleep } from 'node:timers/promises';
import type { Seen } from './in-page.ts';
import { type Onlooker, seenAnew } from './onlooker.ts';
import { OurPlayer, type Player, TheirPlayer } from './players.ts';
import { differences } from './told.ts';

/** A line can die without a word, and a page then waits a while before it calls it lost. */
export const noticedAfter = 30_000;

const longestReturn = 60_000;
const longestAnswer = 20_000;
const longestSlide = 3000;

export interface Compared {
  faults: string[];
  /** What the server's own page has wrong: its makers' business, and good to know beside ours. */
  theirs: string[];
  seen: Map<OurPlayer, Seen>;
}

export async function compareBoards(
  server: URL,
  room: string,
  onlooker: Onlooker,
  players: readonly Player[],
): Promise<Compared> {
  const faults: string[] = [];
  const theirs: string[] = [];
  const seen = new Map<OurPlayer, Seen>();
  const isBack = await Promise.all(players.map(player => settled(player)));

  await stillness(onlooker);

  const anew = await seenAnew(server, room, '10.77.0.2');

  for (const each of differences(onlooker.lumps, anew)) faults.push(`the onlooker and a newcomer: ${each}`);

  for (const [at, player] of players.entries()) {
    const complain = (text: string) => (player.isOurs ? faults : theirs).push(`${player.name}: ${text}`);

    if (!isBack[at]) {
      complain(`not back in the room ${longestReturn / 1000} s after the line was good`);
      continue;
    }

    if (player instanceof TheirPlayer) {
      const other = differences(anew, player.lumps);

      if (other.length) complain(`another board: ${other.slice(0, 2).join('; ')}`);
    }

    if (!(player instanceof OurPlayer)) continue;

    const now = await atRest(player);

    if (!now) {
      complain('the page answers no more');
      continue;
    }

    const lumps = now.groups.map(({ rot = 0, f = false, locked = false, indices, ...group }) => ({
      ...group,
      rot,
      locked,
      flipped: f,
      pieces: indices,
    }));

    seen.set(player, now);

    const other = differences(anew, lumps);

    if (other.length) complain(`another board: ${other.join('; ')}`);
    for (const each of [...now.astray.slice(0, 3), ...now.torn.slice(0, 3)]) complain(each);
  }

  return { faults, theirs, seen };
}

async function settled(player: Player): Promise<boolean> {
  for (const until = Date.now() + longestReturn; Date.now() < until; await sleep(500))
    if (await within(longestAnswer, player.isSettled()).catch(() => false)) return true;

  return false;
}

async function atRest(player: OurPlayer): Promise<Seen | undefined> {
  for (const until = Date.now() + longestSlide; ; await sleep(250)) {
    const now = await within(longestAnswer, player.see()).catch(() => undefined);

    if (!now?.astray.length || Date.now() > until) return now;
  }
}

async function stillness(onlooker: Onlooker) {
  for (const until = Date.now() + 30_000; Date.now() < until; await sleep(250))
    if (Date.now() - (onlooker.doings.at(-1)?.at ?? 0) > 2000) return;
}

export function within<T>(ms: number, promise: Promise<T>): Promise<T> {
  const { promise: late, reject } = Promise.withResolvers<never>();
  const timer = setTimeout(() => reject(new Error(`no answer in ${ms / 1000} s`)), ms);

  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

export function messageOf(problem: unknown): string {
  return problem instanceof Error ? problem.message.split('\n')[0] : String(problem);
}
