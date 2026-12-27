import { Point } from 'rejiggie-client/shapes/plane.s';
import { ReaggieGroup } from './frames.s';
import { GroupSpot, ReaggieReplica } from './replica.m';

/** Their server takes back only what was moved in the last 30 seconds before the connection was lost. */
const keptMs = 60_000;

/** Their server says something every two seconds: later than this, the line is silent. */
export const heardEveryMs = 2500;

const clearedEveryMs = 1000;

const nearby = 1;

/** Their server refuses all that is named at once where one of the groups has just joined another. */
const mostAgain = 3;

const mostSteps = 20;

interface Step extends GroupSpot {
  indices: readonly number[];
}

interface OwnMove {
  set: number;
  was: Step[];
  to?: Step;
  via?: Step[];
  at: number;
  isAsked?: boolean;
  again?: number;
  laidOn?: number;
  late?: Step;
}

export interface TakenBack {
  set: number;
  index: number;
  lies: GroupSpot;
  to: GroupSpot;
  again: number;
}

const stepOf = ({ x, y, rot = 0, f = false, indices }: ReaggieGroup, before?: Step): Step => ({
  x,
  y,
  rot,
  f,
  indices: before?.indices.length === indices.length ? before.indices : [...indices],
});

export const isNear = (one: Point, other: Point) =>
  Math.abs(one.x - other.x) < nearby && Math.abs(one.y - other.y) < nearby;

export const liesAs = (group: ReaggieGroup, spot: GroupSpot) =>
  isNear(group, spot) && (group.rot ?? 0) === spot.rot && !!group.f === spot.f;

const isWithout = (group: ReaggieGroup, step: Step) => {
  const here = new Set(group.indices);

  return step.indices.some(index => !here.has(index));
};

const withSteps = (steps: readonly Step[], more: readonly Step[]) => {
  const all = [...steps, ...more];

  return all.length > mostSteps ? [all[0], ...all.slice(1 - mostSteps)] : all;
};

const mostVia = 25;

const mostJoinedVia = 10 * mostVia;

export class OwnMoves {
  private readonly _moves = new Map<ReaggieGroup, OwnMove>();
  private readonly _lost = new Set<string>();
  private _clearedAt = -Infinity;

  taken(group: ReaggieGroup, now: number) {
    const move = this._moves.get(group);
    const was = move?.was ?? [];
    // Somebody else may have joined it to another since, where it lay.
    const isAsLaid = move?.to && isNear(group, move.to) && group.indices.length === move.to.indices.length;

    this.find(group);
    this.keep(group, {
      set: group.set,
      was: isAsLaid ? was : withSteps(was, [stepOf(group, was.at(-1))]),
      to: move?.to,
      at: now,
    });
  }

  carried(group: ReaggieGroup) {
    const move = this._moves.get(group);

    if (move) move.via = [...(move.via ?? []).slice(1 - mostVia), stepOf(group, move.via?.at(-1))];
  }

  laid(group: ReaggieGroup, now: number) {
    const move = this._moves.get(group);

    if (!move) return;

    // A piece caught again while it glides was never taken from where it was laid.
    const was = move.to ? withSteps(move.was, [move.to]) : move.was;

    move.was = was;
    move.to = stepOf(group, was.at(-1));
    move.at = move.laidOn = now;
    this.keep(group, move);

    // For each of thousands laid at once, the list would be walked past all that were moved to its end.
    if (now - this._clearedAt < clearedEveryMs) return;

    this._clearedAt = now;

    for (const [old, { at }] of this._moves) {
      if (now - at < keptMs) break;

      this._moves.delete(old);
    }
  }

  /** Before two groups become one, which keeps the first; `laid` follows with where that one lies. */
  joins(kept: ReaggieGroup, other: ReaggieGroup, now: number) {
    const [mine, others] = [this._moves.get(kept), this._moves.get(other)];

    this._moves.delete(other);
    this.keep(kept, {
      set: kept.set,
      was: withSteps(mine?.was ?? [], [...(others?.was ?? []), stepOf(other)]),
      to: mine?.to ?? stepOf(kept),
      via: [...(mine?.via ?? []), ...(others?.via ?? [])].slice(-mostJoinedVia),
      at: now,
      again: Math.max(mine?.again ?? 0, others?.again ?? 0),
    });
  }

  /** Somebody else has made two groups one, which keeps the first: what this player moved last goes on with it. */
  goesInto(kept: ReaggieGroup, other: ReaggieGroup) {
    const [mine, others] = [this._moves.get(kept), this._moves.get(other)];

    this._moves.delete(other);
    if (others && others.at > (mine?.at ?? -Infinity)) this.keep(kept, others);
  }

  overtaken(groups: Iterable<ReaggieGroup>) {
    for (const group of groups) {
      const move = this._moves.get(group);

      if (!move) continue;

      move.was = [];
      move.to = undefined;
    }
  }

  heldAt(replica: ReaggieReplica, groups: Iterable<ReaggieGroup>) {
    for (const group of groups) {
      const { was = [], via = [], to } = this._moves.get(group) ?? {};
      const isHere = (spot: Point) => isNear(group, spot);

      if (to && (isHere(to) || isHere(replica.spotAmong(group, to)))) continue;
      if (!was.some(isHere) && !via.some(isHere)) this.overtaken([group]);
    }
  }

  /** The whole room was laid anew: only what is still on its way there can be refused or lost. */
  replaced() {
    for (const [group, { set, at, isAsked, late }] of this._moves)
      this._moves.set(group, { set, was: [], at, isAsked, late });
  }

  clear() {
    this._moves.clear();
    this._lost.clear();
  }

  groups(): ReaggieGroup[] {
    return [...this._moves.keys()];
  }

  laidAt(replica: ReaggieReplica, group: ReaggieGroup): GroupSpot | undefined {
    const to = this._moves.get(group)?.to;

    return to && replica.spotAmong(group, to);
  }

  toAsk(groups: readonly ReaggieGroup[], since: number): ReaggieGroup[] {
    return groups.filter(group => {
      const move = this._moves.get(group);

      if (!move || move.isAsked || move.at <= since) return false;

      move.isAsked = true;

      return true;
    });
  }

  /** What this player touched since then: others' news of it may be older. */
  touchedSince(group: ReaggieGroup, since: number): boolean {
    return (this._moves.get(group)?.at ?? -Infinity) > since;
  }

  layBefore(group: ReaggieGroup, { x, y }: Point) {
    const move = this._moves.get(group);

    if (move) move.was = withSteps(move.was, [{ ...stepOf(group, move.was.at(-1)), x, y }]);
  }

  arrived(replica: ReaggieReplica, groups: readonly ReaggieGroup[]) {
    for (const group of groups) {
      const to = this._moves.get(group)?.to;

      if (to && liesAs(group, replica.spotAmong(group, to))) this.find(group);
    }
  }

  withParts(replica: ReaggieReplica, groups: readonly ReaggieGroup[]): ReaggieGroup[] {
    return [
      ...new Set(
        groups.flatMap(group => {
          const { set, to } = this._moves.get(group) ?? {};

          return set === undefined || !to || !isWithout(group, to)
            ? [group]
            : [group, ...to.indices.flatMap(index => replica.groupAt(set, index) ?? [])];
        }),
      ),
    ];
  }

  /** What the server refused, until it has a few times: then it counts as lost. */
  refused(replica: ReaggieReplica, groups: readonly ReaggieGroup[]): TakenBack[] {
    const back = this.takenBack(replica, groups);

    for (const { set, index, again, to } of back) {
      const group = replica.groupAt(set, index);

      if (!group || again < mostAgain) continue;

      // Where only the join was refused, the piece lies where this player laid it.
      if (!liesAs(group, to)) this.lose(set, group.indices);
      this.overtaken([group]);
    }

    return back.filter(({ again }) => again < mostAgain);
  }

  laidAgain(group: ReaggieGroup, again = 0) {
    const move = this._moves.get(group);

    if (move) move.again = again + 1;

    this.find(group);
  }

  /** Marks what was laid while the line was silent: the server may refuse it, as it comes too late. */
  sentLate(since: number, until: number) {
    for (const move of this._moves.values())
      if (move.to && move.laidOn && move.laidOn > since && move.laidOn <= until) move.late = move.to;
  }

  refusedAt(replica: ReaggieReplica, groups: readonly ReaggieGroup[]) {
    for (const group of groups) {
      const { set = 0, to, laidOn } = this._moves.get(group) ?? {};

      if (to && laidOn && !liesAs(group, replica.spotAmong(group, to))) this.lose(set, to.indices);
    }
  }

  isParted(group: ReaggieGroup): boolean {
    const to = this._moves.get(group)?.to;

    return !!to && isWithout(group, to);
  }

  /** What this player had joined and others took since, where the room now has it apart. Asked before `follow`. */
  apartIn(replica: ReaggieReplica, since: number): ReaggieGroup[] {
    return [...this._moves].flatMap(([{ indices }, { set, at, to }]) => {
      const groups = new Set(indices.flatMap(index => replica.groupAt(set, index) ?? []));

      return !to && at > since && groups.size > 1 ? [...groups] : [];
    });
  }

  isLate(group: ReaggieGroup): boolean {
    return !!this._moves.get(group)?.late;
  }

  judge(replica: ReaggieReplica, groups: readonly ReaggieGroup[]) {
    for (const group of groups) {
      const move = this._moves.get(group);

      if (!move?.late) continue;

      if (liesAs(group, replica.spotAmong(group, move.late))) {
        this.find(group);
        delete move.late;
      } else this.lose(move.set, move.late.indices);
    }
  }

  doubt(replica: ReaggieReplica, since: number) {
    for (const { set, to, laidOn = 0 } of this._moves.values()) {
      if (!to || laidOn <= since) continue;

      const groups = new Set(to.indices.map(index => replica.groupAt(set, index)));

      if ([...groups].some(group => group && !liesAs(group, replica.spotAmong(group, to))))
        this.lose(set, to.indices);
    }
  }

  lose(set: number, indices: readonly number[]) {
    for (const index of indices) this._lost.add(`${set}:${index}`);
  }

  get hasLost(): boolean {
    return this._lost.size > 0;
  }

  takeLost(): number {
    const count = this._lost.size;

    this._lost.clear();
    for (const move of this._moves.values()) delete move.late;

    return count;
  }

  private find({ set, indices }: ReaggieGroup) {
    if (!this._lost.size) return;

    for (const index of indices) this._lost.delete(`${set}:${index}`);
  }

  unmoved(replica: ReaggieReplica): ReaggieGroup[] {
    return [...this._moves].flatMap(([group, { was, to }]) =>
      replica.group(group.id) === group &&
      [...was, ...(to ? [to] : [])].some(
        step => step.indices.length === group.indices.length && isNear(group, step),
      )
        ? [group]
        : [],
    );
  }

  /** After the room was told anew: its groups are other objects then. */
  follow(replica: ReaggieReplica) {
    const moves = [...this._moves];

    this._moves.clear();

    for (const [before, move] of moves) {
      const [index] = (move.to ?? move.late ?? move.was.at(-1) ?? before).indices;
      const group = replica.groupAt(move.set, index);

      if (group) this._moves.set(group, move);
    }
  }

  takenBack(replica: ReaggieReplica, of: Iterable<ReaggieGroup> = this._moves.keys()): TakenBack[] {
    const back = new Map<ReaggieGroup, TakenBack>();

    for (const own of of) {
      const { set, was, to, via = [], laidOn, again = 0 } = this._moves.get(own) ?? { set: 0, was: [] };

      if (!to) continue;

      // Until it is laid down, it was carried from there and not to there.
      const over = laidOn === undefined ? [] : via;

      for (const step of [...was, to, ...over]) {
        const [index] = step.indices;
        const group = replica.groupAt(set, index);

        if (!group || back.has(group) || group.indices.length !== step.indices.length) continue;
        if (!isNear(group, step)) continue;

        const spot = replica.spotAmong(group, to);

        if (!liesAs(group, spot) || group.indices.length < to.indices.length)
          back.set(group, {
            set,
            index,
            lies: stepOf(group),
            to: spot,
            again: Math.max(again, this._moves.get(group)?.again ?? 0),
          });
      }
    }

    return [...back.values()];
  }

  private keep(group: ReaggieGroup, move: OwnMove) {
    this._moves.delete(group);
    this._moves.set(group, move);
  }
}
