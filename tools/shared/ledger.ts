import type { Laid } from './in-page.ts';
import type { Onlooker } from './onlooker.ts';
import type { Lump } from './told.ts';

interface Entry extends Laid {
  at: number;
  by: string;
}

/** The others' last frames may still be on their way when a piece is laid. */
const underWay = 1500;

/** The server puts back what a player who leaves did this long before, and lays down what they held, in their name. */
const putBackWithin = 30_000;

export class Ledger {
  private readonly _onlooker: Onlooker;
  private readonly _laid = new Map<string, Entry>();
  private readonly _lines = new Map<string, string>();
  private readonly _layings: (Laid & { by: string; at: number })[] = [];
  moves = 0;
  lines = 0;
  checked = 0;

  constructor(onlooker: Onlooker) {
    this._onlooker = onlooker;
  }

  lay(by: string, laid: readonly Laid[]) {
    const at = Date.now();

    if (laid.length) this.moves++;

    for (const each of laid) {
      this._laid.set(each.piece, { ...each, by, at });
      this._layings.push({ ...each, by, at });
    }
  }

  say(by: string, line: string) {
    this.lines++;
    this._lines.set(line, by);
  }

  /** Whether every line has come into the room: a player who returns may say only so many at once. */
  get isAllSaid(): boolean {
    return [...this._lines.keys()].every(line => this._onlooker.chat.has(line));
  }

  wrongLines(): string[] {
    const wrong = [...this._lines.keys()].flatMap(line => {
      const times = this._onlooker.chat.get(line)?.size ?? 0;

      return times === 1 ? [] : [`"${line}" is in the chat ${times} times`];
    });

    this._lines.clear();

    return wrong;
  }

  lostMoves(spots: Record<string, [number, number]>, reach: number): Map<string, string[]> {
    const lost = new Map<string, string[]>();
    const lumpOf = new Map<string, Lump>(
      this._onlooker.lumps.flatMap(lump => lump.pieces.map(piece => [`${lump.set}:${piece}`, lump] as const)),
    );
    const last = new Map<Lump, Entry>();

    for (const entry of this._laid.values()) {
      const lump = lumpOf.get(entry.piece);

      if (lump && entry.at > (last.get(lump)?.at ?? 0)) last.set(lump, entry);
    }

    for (const [lump, entry] of last) {
      const doings = this._onlooker.doings.filter(
        ({ at, piece }) => at > entry.at - underWay && lumpOf.get(piece) === lump,
      );

      const isTaken = this._onlooker.markings.some(
        ({ at, kind, name, piece }) =>
          kind === 'select' && at > entry.at - underWay && name !== entry.by && lumpOf.get(piece) === lump,
      );

      const spot = spots[entry.piece];

      if (!spot || isTaken || doings.some(({ name }) => name !== entry.by)) continue;

      this.checked++;

      const [x, y] = spot;

      if (Math.hypot(x - entry.x, y - entry.y) <= reach) continue;

      const after = doings.map(({ kind, at }) => `${kind} ${((at - entry.at) / 1000).toFixed(1)} s`);

      lost.set(entry.by, [
        ...(lost.get(entry.by) ?? []),
        `${entry.piece} laid at ${Math.round(entry.x)},${Math.round(entry.y)} is at ${Math.round(x)},${Math.round(y)}; the room heard: ${after.slice(-6).join(', ') || 'nothing'}`,
      ]);
    }

    this._laid.clear();

    return lost;
  }

  /**
   * The same drop again after someone else had moved the piece: old work done twice. Laid again from where it lay any
   * time before is no repeat: the server had undone what the others did too. Nor is laid down where it was picked up,
   * by the player or by the server when they left, nor what the player laid there anew.
   */
  repeats(names: ReadonlySet<string>): string[] {
    const found: string[] = [];
    const dropped = new Map<string, { at: number; from: ReadonlySet<string> }>();
    const picked = new Map<string, { spot: string; at: number }[]>();
    const touched = new Map<string, { name: string; at: number }[]>();

    this._onlooker.doings.forEach(({ kind, piece, name, x, y, at }) => {
      const spot = `${x.toFixed(1)} ${y.toFixed(1)}`;
      const key = `${name} ${piece} ${spot}`;
      const before = dropped.get(key);
      const picks = picked.get(`${name} ${piece}`) ?? [];
      const from = picks.at(-1)?.spot;
      const all = touched.get(piece) ?? [];

      if (kind === 'pick') picked.set(`${name} ${piece}`, [...picks, { spot, at }]);

      if (kind === 'drop' && names.has(name)) {
        const isMovedByOthers = before && all.some(touch => touch.at > before.at && touch.name !== name);

        const own = this._layings.filter(laying => laying.by === name && laying.piece === piece);
        const first = before && own.findLast(laying => laying.at < before.at + underWay);
        const isThereAgain = (laying: Laid & { at: number }) =>
          !!first &&
          laying.at > first.at &&
          laying.at < at &&
          Math.hypot(laying.x - first.x, laying.y - first.y) < 1;
        const isLaidAnew = own.some(laying => Math.abs(laying.at - at) < underWay || isThereAgain(laying));

        const isPutBack =
          before &&
          picks.some(pick => pick.spot === spot && pick.at > Math.max(before.at, at - putBackWithin));

        if (
          isMovedByOthers &&
          !isPutBack &&
          !isLaidAnew &&
          (from === undefined || (!before.from.has(from) && from !== spot))
        )
          found.push(
            `${name} laid ${piece} on the same spot again after ${((at - before.at) / 1000).toFixed(1)} s`,
          );

        dropped.set(key, { at, from: new Set(picks.map(pick => pick.spot)) });
      }

      all.push({ name, at });
      touched.set(piece, all);
    });

    return found;
  }
}
