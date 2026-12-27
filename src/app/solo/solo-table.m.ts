import { toTurn } from 'rejiggie-client/tabletop/piece/orientation.m';
import {
  Opcode,
  PlacingOpcode,
  encodeFlips,
  encodePlacements,
  encodeRots,
  readFlips,
  readGroupIds,
  readGroups,
  readMerge,
  readMessage,
  readPlacements,
  readTurns,
} from '../transport/codec.m';
import {
  ReaggieFlip,
  ReaggieGroup,
  ReaggieMerge,
  ReaggieMessage,
  ReaggiePlacement,
} from '../transport/frames.s';
import { BoardNote, noteIn } from '../room/board-things.m';
import { clearNotesCommand } from '../room/notes/note-book.m';
import { isHidden } from '../transport/replica.m';
import type { ReaggieRight } from '../rights.m';
import { flipLines } from './flip-lines.m';
import { countIn, sizeOf } from './solo.m';
import { SoloRoom } from './solo.s';

export type SoloAnswer = ArrayBuffer | { type: string; [field: string]: unknown };

const me = 1;
const server = 0xffff;

const rights: readonly ReaggieRight[] = ['Rollback', 'Notes'];

export class SoloTable {
  private readonly _groups = new Map<number, ReaggieGroup>();
  private _facts: SoloRoom['facts'];
  private _hasJoined = false;
  private _notes: readonly BoardNote[];
  private _nextNote: number;

  constructor(private readonly _room: SoloRoom) {
    this._facts = _room.facts;
    this.lay(_room.facts.groups);
    this._notes = _room.notes ?? [];
    this._nextNote = Math.max(-1, ...this._notes.map(({ id }) => id)) + 1;
  }

  get room(): SoloRoom {
    return { ...this._room, notes: this._notes, facts: { ...this._facts, groups: this.groups() } };
  }

  hear(data: string | ArrayBuffer, now: number): SoloAnswer[] {
    const message = readMessage(data);

    return message.text ? this.read(message.text) : this.take(message, now);
  }

  isSolved(set: number): boolean {
    return this.groups().filter(group => group.set === set).length < 2;
  }

  turnOver(set: number): SoloAnswer {
    return this.flip(
      this.groups().filter(group => group.set === set),
      group => !group.f,
      server,
    );
  }

  private groups(): ReaggieGroup[] {
    return [...new Set(this._groups.values())];
  }

  private lay(groups: readonly ReaggieGroup[]) {
    this._groups.clear();

    for (const group of groups) {
      const own = { ...group, ids: [...group.ids], indices: [...group.indices] };

      for (const id of [own.id, ...own.ids]) this._groups.set(id, own);
    }
  }

  private read(text: Record<string, unknown>): SoloAnswer[] {
    if (text['type'] === 'chat') return this.command(String(text['message']));
    if (text['type'] !== 'user') return [];

    const users = {
      type: 'users',
      users: [{ id: me, name: text['name'], color: text['color'], isHost: rights }],
    };

    if (this._hasJoined) return [users];

    this._hasJoined = true;

    const shown = this.reveal();

    const notes = this._notes.length ? [this.noted()] : [];

    return [{ type: 'me', id: me }, users, this.whole(), ...shown, ...notes, { type: 'ready' }];
  }

  private command(line: string): SoloAnswer[] {
    const note = noteIn(line);
    const isCleared = line === clearNotesCommand;
    const gone = /^\/delnote (\d+)$/.exec(line)?.[1];

    if (note) this._notes = [...this._notes, { ...note, id: this._nextNote++ }];
    else if (isCleared) this._notes = [];
    else if (gone) this._notes = this._notes.filter(({ id }) => id !== Number(gone));
    else return [];

    return [this.noted()];
  }

  private noted(): SoloAnswer {
    return { type: 'notes', notes: this._notes };
  }

  private whole(): SoloAnswer {
    return { type: 'room', room: this.room.facts };
  }

  private take({ opcode, view }: ReaggieMessage, now: number): SoloAnswer[] {
    if (!view) return [];

    const named = () => new Set(readGroupIds(view).flatMap(id => this._groups.get(id) ?? []));

    switch (opcode) {
      case Opcode.Pick:
      case Opcode.Move:
      case Opcode.Drop:
        return this.move(readPlacements(view), now);
      case Opcode.Merge:
        return this.join(readMerge(view), now);
      case Opcode.Rotate:
        for (const { id, rot } of readTurns(view)) {
          const group = this._groups.get(id);

          if (group) group.rot = rot;
        }

        return [];
      case Opcode.Flip:
        return this.flipAsked(readFlips(view));
      case Opcode.Lock:
      case Opcode.Unlock:
        for (const group of named()) group.locked = opcode === Opcode.Lock;

        return [view.buffer as ArrayBuffer];
      case Opcode.Revert:
        if (this._facts.endTime) return [];

        this.lay(readGroups(view, 1, !!this._facts.ext?.rotting));

        return [this.whole()];
      default:
        return [];
    }
  }

  private move(placements: readonly ReaggiePlacement[], now: number): SoloAnswer[] {
    const { boardWidth, boardHeight, ext } = this._facts;
    const strays: ReaggiePlacement[] = [];
    const rotting: ReaggieGroup[] = [];

    for (const { id, x, y } of placements) {
      const group = this._groups.get(id);

      if (!group || isHidden(group) || !Number.isFinite(x) || !Number.isFinite(y)) continue;

      group.x = Math.min(boardWidth, Math.max(0, x));
      group.y = Math.min(boardHeight, Math.max(0, y));

      if (group.x !== x || group.y !== y) strays.push({ id: group.id, x: group.x, y: group.y });

      if (ext?.rotting && !group.rotp) {
        group.rotp = now;
        rotting.push(group);
      }
    }

    return [
      ...this.started(now),
      ...(rotting.length ? [encodeRots(rotting)] : []),
      ...(strays.length ? [{ type: 'position_correction', groups: strays }] : []),
    ];
  }

  private started(now: number): SoloAnswer[] {
    return this._facts.startTime ? [] : [this.update({ startTime: now })];
  }

  private update(change: Partial<SoloRoom['facts']>): SoloAnswer {
    this._facts = { ...this._facts, ...change };

    return { type: 'update', room: change };
  }

  private join(merge: ReaggieMerge | undefined, now: number): SoloAnswer[] {
    const kept = merge && this._groups.get(merge.kept);
    const merged = merge && this._groups.get(merge.merged);

    if (!kept || !merged || kept === merged || kept.set !== merged.set) return [this.whole()];

    const { id } = kept;

    kept.id = Math.max(id, merged.id);
    kept.ids.push(...merged.ids, Math.min(id, merged.id));
    kept.indices.push(...merged.indices);
    kept.locked = !!kept.locked || !!merged.locked;
    kept.x = merge.x;
    kept.y = merge.y;

    for (const own of [kept.id, ...kept.ids]) this._groups.set(own, kept);

    const answers = this.started(now);

    if (this._facts.ext?.rotting) {
      kept.rotp = now;
      answers.push(encodeRots([kept]));
    }

    answers.push(...this.reveal(kept));

    if (!this._facts.endTime && this.groups().length === this._facts.sets.length)
      answers.push(this.update({ endTime: now }));

    return answers;
  }

  private reveal(joined?: ReaggieGroup): SoloAnswer[] {
    const shown: ReaggiePlacement[] = [];
    const show = (places: readonly ReaggiePlacement[]) => {
      for (const place of places) {
        const group = this._groups.get(place.id);

        if (!group || !isHidden(group)) continue;

        group.x = place.x;
        group.y = place.y;
        shown.push(place);
      }
    };

    if (joined && this._room.heldBack.length && !this.hasNeighbors(joined)) show(this._room.heldBack);

    for (let before = -1; before !== shown.length;) {
      before = shown.length;

      for (const { until, places } of this._room.bags) {
        const lumps = new Set(until.map(id => this._groups.get(id)));
        const [lump] = lumps;

        if (!until.length || (lumps.size === 1 && lump && !isHidden(lump))) show(places);
      }
    }

    return shown.length ? [encodePlacements(Opcode.Drop as PlacingOpcode, server, shown)] : [];
  }

  private hasNeighbors({ indices, set }: ReaggieGroup): boolean {
    const own = new Set(indices);
    const around = new Set(
      indices.flatMap(index => this.besides(index, set)).filter(index => !own.has(index)),
    );

    return this.groups().some(
      group => group.set === set && !isHidden(group) && group.indices.some(index => around.has(index)),
    );
  }

  private besides(index: number, set: number): readonly number[] {
    if (this._room.neighbors) return this._room.neighbors[index] ?? [];

    const { cols, rows } = this._facts.sets[set];
    const col = index % cols;

    return [
      ...(col > 0 ? [index - 1] : []),
      ...(col < cols - 1 ? [index + 1] : []),
      ...(index >= cols ? [index - cols] : []),
      ...(index < cols * (rows - 1) ? [index + cols] : []),
    ];
  }

  private flipAsked(flips: readonly Pick<ReaggieFlip, 'id' | 'f' | 'asOne'>[]): SoloAnswer[] {
    const wanted = new Map<ReaggieGroup, boolean>();
    const block = new Set(flips.filter(({ asOne }) => asOne).map(({ id }) => this._groups.get(id)));

    for (const { id, f } of flips) {
      const group = this._groups.get(id);

      if (!group) continue;

      const together = this._facts.sets[group.set].linked
        ? this.groups().filter(({ set }) => set === group.set)
        : [group];

      for (const one of together) wanted.set(one, f);
    }

    return wanted.size ? [this.flip([...wanted.keys()], group => !!wanted.get(group), me, block)] : [];
  }

  private flip(
    groups: readonly ReaggieGroup[],
    to: (group: ReaggieGroup) => boolean,
    by: number,
    block: ReadonlySet<ReaggieGroup | undefined> = new Set(),
  ): SoloAnswer {
    const lines = this.linesFor(
      groups.filter(group => !!group.f !== to(group)),
      block,
      by,
    );

    for (const group of groups) {
      const f = to(group);

      if (!!group.f === f) continue;

      group.f = f;
      group.rot = this._facts.rotation ? toTurn(-(group.rot ?? 0)) : 0;
      this.mirror(group, lines.get(group.id));
    }

    return encodeFlips(
      by,
      groups.map(({ id, f, x, y }) => ({ id, f: !!f, x, y })),
    );
  }

  private linesFor(
    groups: readonly ReaggieGroup[],
    block: ReadonlySet<ReaggieGroup | undefined>,
    by: number,
  ): ReadonlyMap<number, number> {
    const { sets } = this._facts;
    const lines = new Map<number, number>();

    sets.forEach((set, at) => {
      const own = groups.filter(group => group.set === at && !isHidden(group));

      if (!set.linked && by !== server) return;

      const boxes = own.map(group => ({
        ...sizeOf(group, set),
        id: group.id,
        x: group.x,
        y: group.y,
        pieces: group.indices.length,
        asOne: block.has(group),
      }));

      for (const [id, line] of flipLines(boxes, Math.sqrt((set.width * set.height) / countIn(set))))
        lines.set(id, line);
    });

    return lines;
  }

  private mirror(group: ReaggieGroup, line: number | undefined) {
    if (line === undefined) return;

    const { boardWidth, sets } = this._facts;
    const { width } = sizeOf(group, sets[group.set]);

    group.x =
      width >= boardWidth
        ? boardWidth / 2
        : Math.min(Math.max(2 * line - group.x, width / 2), boardWidth - width / 2);
  }
}
