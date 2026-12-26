import { PiecePlacement, PlacedFacing, Puzzle, RoomSnapshot } from 'rejiggie-client/shapes/hub.s';
import { Point, Size } from 'rejiggie-client/shapes/plane.s';
import { AnyCut, cellSide } from 'rejiggie-client/tabletop/cut/cells.m';
import { Facing, toBoardFrame, toTurn } from 'rejiggie-client/tabletop/piece/orientation.m';
import {
  BoardSize,
  cutBoard,
  defaultJoinTolerance,
  footprintOf,
  giveCuts,
  Piece,
} from 'rejiggie-client/tabletop/piece/piece.m';
import { reaggieCells } from '../cut/cells.m';
import { ReaggieFace, facesOf, nameOf } from '../cut/face.m';
import {
  ReaggieFlip,
  ReaggieGroup,
  ReaggiePlacement,
  ReaggieRoom,
  ReaggieSet,
  ReaggieTurn,
} from './frames.s';
import { ReaggieCutRules, cutRulesOf, reaggieCuts } from '../cut/lattice.m';

export type ReaggieProblem = 'cut' | 'empty';

export function playerIdOf(userId: number): string {
  return `r${userId}`;
}

const sizeTolerance = 0.005;

const hiddenAt = 0xdead0000;

const cutHere = 'reaggie:replica';

interface Slot {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  side: number;
  neighbors: readonly number[];

  anchorX: number;
  anchorY: number;
}

export interface GroupSpot extends Point {
  rot: number;
  f: boolean;
}

export interface GroupJoin extends Point {
  kept: ReaggieGroup;
  merged: ReaggieGroup;
}

export function facingOfGroup(group: Pick<ReaggieGroup, 'rot' | 'f'>): Facing {
  return { turn: toTurn(group.rot ?? 0), flipped: !!group.f };
}

export function isHidden(group: Point): boolean {
  return group.x >= hiddenAt || group.y >= hiddenAt;
}

const liesAs = (group: ReaggieGroup, before?: ReaggieGroup) =>
  !!before &&
  group.indices.length === before.indices.length &&
  Math.abs(group.x - before.x) < 0.01 &&
  Math.abs(group.y - before.y) < 0.01 &&
  (group.rot ?? 0) === (before.rot ?? 0) &&
  !!group.f === !!before.f;

export class ReaggieReplica {
  private readonly _moved = new Set<number>();

  private _room?: Omit<ReaggieRoom, 'groups'>;
  private _problem?: ReaggieProblem;
  private _puzzles: Puzzle[] = [];
  private readonly _faces = new Map<string, ReaggieFace>();
  private _cuts: AnyCut[] = [];
  private _board: BoardSize = { width: 0, height: 0 };

  private _roomBoard: BoardSize = { width: 0, height: 0 };
  /** The size whose middle lies on the middle of the cut: the board grows to the right and down from there. */
  private _laidBoard: BoardSize = this._roomBoard;
  private _scale = 1;

  private _cutFrom = '';

  private readonly _groups = new Map<number, ReaggieGroup>();

  private _slots: Slot[][] = [];
  /** Per set the most that one piece measures, width and height together. */
  private _widest: number[] = [];

  private readonly _places = new Map<string, { set: number; index: number }>();

  private _groupAt: (ReaggieGroup | undefined)[][] = [];

  private _middles = new WeakMap<ReaggieGroup, Point>();

  private _outOfStep = false;

  get room(): Omit<ReaggieRoom, 'groups'> | undefined {
    return this._room;
  }

  get whole(): ReaggieRoom | undefined {
    return this._room && { ...this._room, groups: this.groups() };
  }

  get problem(): ReaggieProblem | undefined {
    return this._problem;
  }

  get puzzles(): readonly Puzzle[] {
    return this._puzzles;
  }

  get faces(): ReadonlyMap<string, ReaggieFace> {
    return this._faces;
  }

  get cuts(): readonly AnyCut[] {
    return this._cuts;
  }

  get board(): BoardSize {
    return this._board;
  }

  get outOfStep(): boolean {
    return this._outOfStep;
  }

  get table(): { tablew: number; tableh: number; tablex: number; tabley: number } | undefined {
    if (!this._board.width || !this._roomBoard.width || this._problem) return undefined;

    const tablew = ((this._roomBoard.width * this._scale) / this._board.width) * 100;
    const tableh = ((this._roomBoard.height * this._scale) / this._board.height) * 100;

    const corner = this.toBoard(0, 0);

    return {
      tablew,
      tableh,
      tablex: (corner.x / this._board.width) * 100,
      tabley: (corner.y / this._board.height) * 100,
    };
  }

  adopt(
    room: ReaggieRoom,
    pictureAt: (image: string) => string | undefined = () => undefined,
    isReturn = false,
  ): boolean {
    const before = new Map(this._groups);
    // Who picked up a group that is joined only here has the one of that number, not what fell off it.
    const holderBefore = (id: number) => (before.get(id)?.id === id ? before.get(id)?.dragged : undefined);
    const cutFrom = JSON.stringify([room.sets, room.seed, !!room.flipping, cutRulesOf(room)]);
    const again = cutFrom === this._cutFrom && !this._problem;

    this._room = { ...room };
    delete (this._room as Partial<ReaggieRoom>).groups;
    this._roomBoard = { width: room.boardWidth, height: room.boardHeight };
    this._groups.clear();
    this._moved.clear();

    if (again) {
      this._groupAt = room.sets.map(() => []);
      this._outOfStep = false;

      for (const group of room.groups)
        this.keep({
          ...group,
          ids: [...group.ids],
          indices: [...group.indices],
          dragged: group.dragged ?? holderBefore(group.id),
        });

      if (isReturn)
        for (const group of this.groups())
          if (!liesAs(group, before.get(group.id))) this._moved.add(group.id);

      return true;
    }

    this._cutFrom = cutFrom;
    this._laidBoard = this._roomBoard;
    this._places.clear();
    this._puzzles = [];
    this._cuts = [];
    this._slots = [];
    this._groupAt = [];
    this._outOfStep = false;

    const rules = cutRulesOf(room);

    this._problem = problemOf(room, rules);

    if (this._problem) return false;

    this._faces.clear();
    this._puzzles = room.sets.map((set, at) => puzzleOf(set, at, room, pictureAt, this._faces));

    const scales = room.sets.map(
      (set, index) => (footprintOf(this._puzzles[index]).height * cellSide) / set.height,
    );

    this._scale = Math.min(...scales);
    this._puzzles = this._puzzles.map((puzzle, index) =>
      scales[index] / this._scale - 1 > sizeTolerance
        ? { ...puzzle, pieceScale: this._scale / scales[index] }
        : puzzle,
    );

    const lattices = reaggieCuts(room.sets, rules);

    this._cuts = room.sets.map((set, index) => {
      if (!set.sites?.length) return lattices[index];

      const { width, height } = footprintOf(this._puzzles[index]);

      return reaggieCells(set.sites, set, rules, width * cellSide, height * cellSide);
    });

    giveCuts(cutHere, this._cuts);

    const { pieces, board } = cutBoard({ roomId: cutHere, puzzles: this._puzzles, cutSeed: room.seed });

    giveCuts(cutHere);

    this._board = board;
    this._slots = room.sets.map(() => []);
    this._widest = room.sets.map(() => 0);
    this._groupAt = room.sets.map(() => []);

    for (const piece of pieces) {
      this._slots[piece.puzzle][piece.at] = {
        id: piece.id,
        x: piece.homeX + piece.w / 2,
        y: piece.homeY + piece.h / 2,
        w: piece.w,
        h: piece.h,
        side: piece.side,
        neighbors: piece.neighbors,
        ...this.anchorOf(room.sets[piece.puzzle], piece),
      };
      this._places.set(piece.id, { set: piece.puzzle, index: piece.at });
      this._widest[piece.puzzle] = Math.max(this._widest[piece.puzzle], piece.w + piece.h);
    }

    for (const group of room.groups)
      this.keep({ ...group, ids: [...group.ids], indices: [...group.indices] });

    return false;
  }

  forget() {
    this._room = undefined;
    this._problem = undefined;
    this._cutFrom = '';
    this._puzzles = [];
    this._cuts = [];
    this._slots = [];
    this._groupAt = [];
    this._faces.clear();
    this._places.clear();
    this._groups.clear();
    this._moved.clear();
    this._outOfStep = false;
  }

  forgetHolders() {
    for (const group of this.groups()) delete group.dragged;
  }

  update(change: Partial<Omit<ReaggieRoom, 'groups'>>): boolean {
    if (!this._room) return false;

    const before = this._roomBoard;

    this._room = { ...this._room, ...change };
    this._roomBoard = { width: this._room.boardWidth, height: this._room.boardHeight };

    return before.width !== this._roomBoard.width || before.height !== this._roomBoard.height;
  }

  snapshot(sequence: number): RoomSnapshot {
    const shown = !this._problem && !!this._room;
    const groups = shown ? this.groups() : [];

    return {
      sequence,
      isDelta: false,
      hasBoard: shown,
      chapter: 0,
      puzzles: shown ? [...this._puzzles] : [],
      scatterMode: 'grid',
      seed: this._room?.seed ?? 0,
      pieces: groups.flatMap(group =>
        this.placementsOf(group).map(({ pieceId, ...at }) => ({
          id: pieceId,
          ...at,
          sequence: this.sequenceOf(group, sequence),
        })),
      ),
      events: [],
      selections: groups
        .filter(group => typeof group.selected === 'number')
        .flatMap(group =>
          this.pieceIdsOf(group).map(pieceId => ({
            pieceId,
            playerId: playerIdOf(group.selected as number),
          })),
        ),
      locks: groups.filter(group => group.locked).flatMap(group => this.pieceIdsOf(group)),
      hosted: false,
    };
  }

  changes(me: number, sequence: number): Pick<RoomSnapshot, 'isDelta' | 'events' | 'pieces'> {
    return {
      isDelta: true,
      pieces: [],
      events: this.groups()
        .filter(group => group.dragged !== me)
        .flatMap(group =>
          this.placementsOf(group).map(placement => ({
            sequence: this.sequenceOf(group, sequence),
            playerId: '',
            type: 'Drop',
            atUtc: '',
            ...placement,
          })),
        ),
    };
  }

  /** These only seem moved, as this player was carrying them when the connection was lost. */
  lieAsBefore(groups: readonly ReaggieGroup[]) {
    for (const { id } of groups) this._moved.delete(id);
  }

  private sequenceOf({ id }: ReaggieGroup, sequence: number): number {
    return this._moved.has(id) ? sequence : 0;
  }

  groups(): ReaggieGroup[] {
    return [...new Set(this._groups.values())];
  }

  group(id: number): ReaggieGroup | undefined {
    return this._groups.get(id);
  }

  named(ids: readonly number[]): ReaggieGroup[] {
    const groups = new Set<ReaggieGroup>();

    for (const id of ids) {
      const group = this._groups.get(id);

      if (group) groups.add(group);
      else this._outOfStep = true;
    }

    return [...groups];
  }

  groupsOf(pieceIds: readonly string[]): ReaggieGroup[] {
    return [...new Set(pieceIds.flatMap(id => this.groupOf(id) ?? []))];
  }

  groupOf(pieceId: string): ReaggieGroup | undefined {
    const place = this._places.get(pieceId);

    return place && this._groupAt[place.set][place.index];
  }

  sizeOf(pieceId: string): Size | undefined {
    const place = this._places.get(pieceId);
    const slot = place && this._slots[place.set][place.index];

    return slot && { width: slot.w, height: slot.h };
  }

  isSolved(set: number): boolean {
    const first = this.groupAt(set, 0);

    return !!first && first.indices.length === this._slots[set]?.length;
  }

  groupAt(set: number, index: number): ReaggieGroup | undefined {
    return this._groupAt[set]?.[index];
  }

  place(placements: readonly ReaggiePlacement[]): PiecePlacement[] {
    return this.move(placements).flatMap(group => this.placementsOf(group));
  }

  move(placements: readonly ReaggiePlacement[]): ReaggieGroup[] {
    const moved: ReaggieGroup[] = [];

    for (const placement of placements) {
      const group = this._groups.get(placement.id);

      if (!group) {
        this._outOfStep = true;
        continue;
      }

      group.x = placement.x;
      group.y = placement.y;
      moved.push(group);
    }

    return moved;
  }

  turn(turns: readonly ReaggieTurn[]): ReaggieGroup[] {
    return turns.flatMap(({ id, rot }) =>
      this.named([id]).map(group => {
        group.rot = rot;

        return group;
      }),
    );
  }

  flip(flips: readonly ReaggieFlip[]): ReaggieGroup[] {
    return flips.flatMap(({ id, f, x, y }) =>
      this.named([id]).map(group => {
        if (!!group.f !== f) {
          group.f = f;
          group.rot = this._room?.rotation ? toTurn(-(group.rot ?? 0)) : 0;
        }

        group.x = x;
        group.y = y;

        return group;
      }),
    );
  }

  merge(kept: number, merged: number, x: number, y: number): PiecePlacement[] {
    const a = this._groups.get(kept);
    const b = this._groups.get(merged);

    if (!a || !b) {
      this._outOfStep = true;
      return [];
    }

    if (a === b) {
      a.x = x;
      a.y = y;

      return this.placementsOf(a);
    }

    const removed = Math.min(a.id, b.id);

    a.id = Math.max(a.id, b.id);
    a.indices.push(...b.indices);
    a.ids.push(...b.ids, removed);
    a.locked = !!a.locked || !!b.locked;
    a.x = x;
    a.y = y;
    delete a.selected;
    delete a.dragged;
    this.keep(a);

    return this.placementsOf(a);
  }

  upsert(groups: readonly ReaggieGroup[]): PiecePlacement[] {
    const moved: PiecePlacement[] = [];

    for (const incoming of groups) {
      const group = { ...incoming, ids: [...incoming.ids], indices: [...incoming.indices] };
      const replaced = new Set(group.indices.flatMap(index => this._groupAt[group.set]?.[index] ?? []));

      for (const [id, old] of [...this._groups]) if (replaced.has(old)) this._groups.delete(id);

      this.keep(group);
      moved.push(...this.placementsOf(group));
    }

    return moved;
  }

  pieceIdsOf(group: ReaggieGroup): string[] {
    const slots = this._slots[group.set] ?? [];

    return group.indices.flatMap(index => slots[index]?.id ?? []);
  }

  placementsOf(group: ReaggieGroup, only?: number): PiecePlacement[] {
    const slots = this._slots[group.set];

    if (!slots) return [];

    const facing = facingOfGroup(group);
    const middle = this.middleOf(group);
    const center = this.toBoard(group.x, group.y);
    const count = Math.min(only ?? Infinity, group.indices.length);
    const placements: PiecePlacement[] = [];

    for (let nth = 0; nth < count; nth++) {
      const slot = slots[group.indices[nth]] as Slot | undefined;

      if (!slot) continue;

      const step = toBoardFrame(facing, slot.x - middle.x, slot.y - middle.y);
      const placement: PiecePlacement = {
        pieceId: slot.id,
        x: center.x + step.x - slot.w / 2,
        y: center.y + step.y - slot.h / 2,
      };

      if (this._room?.rotation || facing.turn) placement.turn = facing.turn;
      if (this._room?.flipping || facing.flipped) placement.flipped = facing.flipped;

      placements.push(placement);
    }

    return placements;
  }

  spotFrom(group: ReaggieGroup, placement: PiecePlacement): GroupSpot {
    const place = this._places.get(placement.pieceId);
    const facing = this.facingFrom(group, placement);

    if (!place) return { x: group.x, y: group.y, rot: facing.turn, f: facing.flipped };

    const slot = this._slots[place.set][place.index];
    const middle = this.middleOf(group);
    const step = toBoardFrame(facing, slot.x - middle.x, slot.y - middle.y);

    const { x, y } = this.toRoom(placement.x + slot.w / 2 - step.x, placement.y + slot.h / 2 - step.y);

    return { x, y, rot: facing.turn, f: facing.flipped };
  }

  touching(group: ReaggieGroup, mayJoin: (other: ReaggieGroup) => boolean = () => true): ReaggieGroup[] {
    const slots = this._slots[group.set];

    if (!slots || isHidden(group)) return [];

    const found: ReaggieGroup[] = [];
    const seen = group.indices.length > 1 ? new Set<ReaggieGroup>() : undefined;
    const groupAt = this._groupAt[group.set];
    const facing = facingOfGroup(group);
    const isAlone = group.indices.length === 1;
    let middle: Point | undefined;

    for (const index of group.indices) {
      for (const next of slots[index]?.neighbors ?? []) {
        const other = next < 0 ? undefined : groupAt[next];

        if (!other || other === group || (seen ? seen.has(other) : found.includes(other))) continue;

        seen?.add(other);

        if (toTurn(other.rot ?? 0) !== facing.turn || !!other.f !== facing.flipped || !mayJoin(other))
          continue;

        const dx = (other.x - group.x) * this._scale;
        const dy = (other.y - group.y) * this._scale;

        if (
          isAlone &&
          other.indices.length === 1 &&
          Math.abs(dx) + Math.abs(dy) > this._widest[group.set] * 3
        )
          continue;

        middle ??= this.middleOf(group);

        const apart = this.middleOf(other);
        const step = toBoardFrame(facing, apart.x - middle.x, apart.y - middle.y);
        const limit = slots[index].side * defaultJoinTolerance;

        if (Math.abs(dx - step.x) <= limit && Math.abs(dy - step.y) <= limit) found.push(other);
      }
    }

    return found;
  }

  spotAmong(group: ReaggieGroup, whole: GroupSpot & { indices: readonly number[] }): GroupSpot {
    const { indices } = group;

    if (indices.length === whole.indices.length && indices.every((index, at) => index === whole.indices[at]))
      return { x: whole.x, y: whole.y, rot: toTurn(whole.rot), f: whole.f };

    const first = group.indices.find(index => whole.indices.includes(index)) ?? group.indices[0];
    const lying = { ...group, ...whole, indices: [first, ...whole.indices.filter(index => index !== first)] };
    const [placement] = this.placementsOf(lying, 1);

    return placement ? this.spotFrom(group, placement) : whole;
  }

  joined(anchor: ReaggieGroup, other: ReaggieGroup): GroupJoin {
    const middle = this.middleOf(anchor);
    const both = this.middleOf({ ...anchor, indices: [...anchor.indices, ...other.indices] });
    const step = toBoardFrame(facingOfGroup(anchor), both.x - middle.x, both.y - middle.y);

    return {
      kept: anchor,
      merged: other,
      x: anchor.x + step.x / this._scale,
      y: anchor.y + step.y / this._scale,
    };
  }

  tidied(layout: readonly ReaggieGroup[]): ReaggiePlacement[] {
    const groups = this.groups().filter(group => !isHidden(group));
    const frames = this._puzzles.map((puzzle, set) => {
      const last = puzzle.cols * puzzle.rows - 1;
      const corners = [0, puzzle.cols - 1, last - puzzle.cols + 1, last];
      const [frame] = groups
        .filter(
          group =>
            group.set === set &&
            !puzzle.cells &&
            corners.filter(corner => group.indices.includes(corner)).length > 2,
        )
        .sort((one, other) => other.indices.length - one.indices.length);

      return frame && this.reachOf(frame);
    });

    const spots = new Map<string, ReaggieGroup>();

    for (const each of layout) {
      for (const index of each.indices) {
        const key = `${each.set}:${index}`;

        if (!spots.has(key)) spots.set(key, each);
      }
    }

    return groups.flatMap(group => {
      const frame = frames[group.set];

      if (group.indices.length > 1 || group.locked) return [];

      if (
        frame &&
        group.x >= frame.left &&
        group.x <= frame.right &&
        group.y >= frame.top &&
        group.y <= frame.bottom
      )
        return [];

      const first = spots.get(`${group.set}:${group.indices[0]}`);

      return first && !isHidden(first) ? [{ id: group.id, x: first.x, y: first.y }] : [];
    });
  }

  toBoard(x: number, y: number): Point {
    return {
      x: this._board.width / 2 + (x - this._laidBoard.width / 2) * this._scale,
      y: this._board.height / 2 + (y - this._laidBoard.height / 2) * this._scale,
    };
  }

  toRoom(x: number, y: number): Point {
    return {
      x: this._laidBoard.width / 2 + (x - this._board.width / 2) / this._scale,
      y: this._laidBoard.height / 2 + (y - this._board.height / 2) / this._scale,
    };
  }

  private facingFrom(group: ReaggieGroup, placement: PlacedFacing): Facing {
    const lies = facingOfGroup(group);

    return {
      turn: this._room?.rotation && placement.turn !== undefined ? toTurn(placement.turn) : lies.turn,
      flipped: this._room?.flipping && placement.flipped !== undefined ? placement.flipped : lies.flipped,
    };
  }

  private facingShown(facing: Facing): PlacedFacing {
    return {
      ...(this._room?.rotation || facing.turn ? { turn: facing.turn } : {}),
      ...(this._room?.flipping || facing.flipped ? { flipped: facing.flipped } : {}),
    };
  }

  private keep(group: ReaggieGroup) {
    this._middles.delete(group);
    this._groups.set(group.id, group);

    for (const id of group.ids) this._groups.set(id, group);

    const at = this._groupAt[group.set];

    if (at) for (const index of group.indices) at[index] = group;
  }

  private anchorOf(set: ReaggieSet, piece: Piece): { anchorX: number; anchorY: number } {
    const site = set.sites?.[piece.at];

    if (!site || !piece.within)
      return { anchorX: piece.homeX + piece.w / 2, anchorY: piece.homeY + piece.h / 2 };

    const { width, height } = footprintOf(this._puzzles[piece.puzzle]);

    return {
      anchorX: piece.homeX - piece.within[0] + (site[0] * width * cellSide) / set.imageWidth,
      anchorY: piece.homeY - piece.within[1] + (site[1] * height * cellSide) / set.imageHeight,
    };
  }

  private reachOf(group: ReaggieGroup): { left: number; right: number; top: number; bottom: number } {
    const facing = facingOfGroup(group);
    const middle = this.middleOf(group);
    const reach = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };

    for (const index of group.indices) {
      const { x, y } = this._slots[group.set][index];
      const step = toBoardFrame(facing, x - middle.x, y - middle.y);

      reach.left = Math.min(reach.left, group.x + step.x / this._scale);
      reach.right = Math.max(reach.right, group.x + step.x / this._scale);
      reach.top = Math.min(reach.top, group.y + step.y / this._scale);
      reach.bottom = Math.max(reach.bottom, group.y + step.y / this._scale);
    }

    return reach;
  }

  private middleOf(group: ReaggieGroup): Point {
    const alone =
      group.indices.length === 1 && (this._slots[group.set][group.indices[0]] as Slot | undefined);

    if (alone) return { x: alone.anchorX, y: alone.anchorY };

    const known = this._middles.get(group);

    if (known) return known;

    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;

    for (const index of group.indices) {
      const slot = this._slots[group.set][index] as Slot | undefined;

      if (!slot) continue;

      left = Math.min(left, slot.anchorX - slot.w / 2);
      top = Math.min(top, slot.anchorY - slot.h / 2);
      right = Math.max(right, slot.anchorX + slot.w / 2);
      bottom = Math.max(bottom, slot.anchorY + slot.h / 2);
    }

    const middle = { x: (left + right) / 2, y: (top + bottom) / 2 };

    this._middles.set(group, middle);

    return middle;
  }
}

function puzzleOf(
  set: ReaggieSet,
  at: number,
  room: ReaggieRoom,
  pictureAt: (image: string) => string | undefined,
  faces: Map<string, ReaggieFace>,
): Puzzle {
  const front = pictureAt(set.image);
  const behind = set.image2 ? pictureAt(set.image2) : undefined;
  const drawn = facesOf(set, front, behind, at);
  const up = sideOf(drawn.front, front);

  for (const face of [drawn.front, drawn.back]) if (face) faces.set(nameOf(face), face);

  const cells = set.sites?.length;

  return {
    rows: cells ? 1 : set.rows,
    cols: cells ?? set.cols,
    pieceAspect: cells ? 1 : set.width / set.cols / (set.height / set.rows),
    width: set.imageWidth,
    height: set.imageHeight,
    seed: room.seed,
    compact: true,
    ...(cells ? { cells } : {}),
    ...up,
    ...(room.flipping && (set.image2 || !set.xf)
      ? { back: set.image2 ? sideOf(drawn.back, behind) : up }
      : {}),
  };
}

function sideOf(face: ReaggieFace | undefined, whole: string | undefined): Pick<Puzzle, 'picture' | 'moves'> {
  const picture = face ? nameOf(face) : whole;

  return { ...(picture ? { picture } : {}), ...(face?.film ? { moves: true } : {}) };
}

function problemOf(room: ReaggieRoom, rules: ReaggieCutRules): ReaggieProblem | undefined {
  if (!room.sets?.length) return 'empty';
  if (
    room.sets.some(set => !set.sites?.length && (set.count !== undefined || !(set.cols > 0 && set.rows > 0)))
  )
    return 'empty';
  if (!Number.isFinite(rules.tabSize) || !Number.isFinite(rules.jitter)) return 'cut';

  return undefined;
}
