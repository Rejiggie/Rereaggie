import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PiecePlacement } from 'rejiggie-client/shapes/hub.s';
import { CellCut } from 'rejiggie-client/tabletop/cut/cells.m';
import { isJoined } from 'rejiggie-client/tabletop/piece/join.m';
import { middleOf } from 'rejiggie-client/tabletop/piece/orientation.m';
import { cutBoard, giveCuts, Piece } from 'rejiggie-client/tabletop/piece/piece.m';
import { readMerge, readMessage, readPlacements } from '../../app/transport/codec.m';
import { ReaggieRoom } from '../../app/transport/frames.s';
import { ReaggieReplica } from '../../app/transport/replica.m';

interface Recording {
  room: string;
  cols: number;
  rows: number;
  watcherId: number;
  actorId: number;
  frames: { t: number; text?: string; binary?: string }[];
}

function recording(name = 'recorded-room'): Recording {
  return JSON.parse(readFileSync(join(__dirname, `../fixtures/${name}.json`), 'utf8')) as Recording;
}

function frameData(frame: Recording['frames'][number]): string | ArrayBuffer {
  if (frame.text !== undefined) return frame.text;

  return new Uint8Array(Buffer.from(frame.binary ?? '', 'base64')).buffer;
}

function recordedRoom(): ReaggieRoom {
  const message = recording()
    .frames.map(frame => readMessage(frameData(frame)))
    .find(({ type }) => type === 'room');

  return message!.text!['room'] as ReaggieRoom;
}

function piecesAt(replica: ReaggieReplica, placements: readonly PiecePlacement[]): Piece[] {
  const { pieces } = cutBoard({ roomId: '', puzzles: [...replica.puzzles], cutSeed: 0 });
  const byId = new Map(placements.map(placement => [placement.pieceId, placement]));

  for (const piece of pieces) {
    const placement = byId.get(piece.id)!;

    piece.x = placement.x;
    piece.y = placement.y;
  }

  return pieces;
}

function cutBoardOf(replica: ReaggieReplica): Piece[] {
  giveCuts('spec', replica.cuts);

  const { pieces } = cutBoard({ roomId: 'spec', puzzles: [...replica.puzzles], cutSeed: 0 });

  giveCuts('spec');

  return pieces;
}

const pieceOf = (pieces: Piece[], row: number, col: number) =>
  pieces.find(piece => piece.row === row && piece.col === col)!;

describe('ReaggieReplica', () => {
  it('shows the recorded room as one 6 by 4 puzzle', () => {
    const replica = new ReaggieReplica();

    replica.adopt(recordedRoom());

    const state = replica.snapshot(1);

    expect(replica.problem).toBeUndefined();
    expect(state.hasBoard).toBe(true);
    expect(state.puzzles).toEqual([
      {
        rows: 4,
        cols: 6,
        pieceAspect: 2666.666666666667 / 6 / (1500 / 4),
        width: 800,
        height: 450,
        seed: 5207,
        compact: true,
      },
    ]);
    expect(new Set(state.pieces.map(piece => piece.id)).size).toBe(24);
    expect(replica.cuts[0].settings.tabSize).toBe(0.1);
  });

  it('keeps Reaggie distances in proportion and centers a group on its cells', () => {
    const replica = new ReaggieReplica();
    const room = recordedRoom();

    replica.adopt(room);

    const pieces = piecesAt(
      replica,
      replica.snapshot(1).pieces.map(p => ({ pieceId: p.id, x: p.x, y: p.y })),
    );
    const set = room.sets[0];
    const scale = pieces[0].h / (set.height / set.rows);
    const groupOf = (index: number) => room.groups.find(group => group.indices.includes(index))!;
    const a = pieceOf(pieces, 0, 0);
    const b = pieceOf(pieces, 3, 5);
    const ga = groupOf(0);
    const gb = groupOf(23);

    expect(b.x - a.x).toBeCloseTo((gb.x - ga.x) * scale, 6);
    expect(b.y - a.y).toBeCloseTo((gb.y - ga.y) * scale, 6);
    expect(replica.toBoard(ga.x, ga.y).x - a.x).toBeCloseTo(a.w / 2, 6);
    expect(replica.toBoard(ga.x, ga.y).y - a.y).toBeCloseTo(a.h / 2, 6);
  });

  it('joins what Reaggie merged, and only that', () => {
    const replica = new ReaggieReplica();

    replica.adopt(recordedRoom());

    let placements = replica.snapshot(1).pieces.map(p => ({ pieceId: p.id, x: p.x, y: p.y }));
    const apply = (moved: PiecePlacement[]) => {
      const byId = new Map(moved.map(m => [m.pieceId, m]));

      placements = placements.map(p => byId.get(p.pieceId) ?? p);
    };

    for (const { opcode = 0, view } of recording().frames.map(frame => readMessage(frameData(frame)))) {
      const merge = view && opcode === 0x06 ? readMerge(view) : undefined;

      if (view && opcode >= 0x01 && opcode <= 0x03) apply(replica.place(readPlacements(view)));
      if (merge) apply(replica.merge(merge.kept, merge.merged, merge.x, merge.y));
    }

    const pieces = piecesAt(replica, placements);

    expect(isJoined(pieceOf(pieces, 0, 0), pieceOf(pieces, 0, 1))).toBe(true);
    expect(isJoined(pieceOf(pieces, 0, 1), pieceOf(pieces, 0, 2))).toBe(false);
    expect(isJoined(pieceOf(pieces, 0, 0), pieceOf(pieces, 1, 0))).toBe(false);
    expect(replica.pieceIdsOf(replica.group(1)!)).toEqual(expect.arrayContaining(['p-0-0', 'p-0-1']));
    expect(replica.group(0)).toBe(replica.group(1));
  });

  it('maps a point of its board back to where Reaggie has it', () => {
    const replica = new ReaggieReplica();

    replica.adopt(recordedRoom());

    const there = replica.toBoard(1234, 567);
    const back = replica.toRoom(there.x, there.y);

    expect(back.x).toBeCloseTo(1234, 6);
    expect(back.y).toBeCloseTo(567, 6);
  });

  it('lists locks and selections in the state', () => {
    const replica = new ReaggieReplica();

    replica.adopt(recordedRoom());
    replica.group(6)!.locked = true;
    replica.group(7)!.selected = 2;

    const state = replica.snapshot(1);

    expect(state.locks).toEqual(['p-1-0']);
    expect(state.selections).toEqual([{ pieceId: 'p-1-1', playerId: 'r2' }]);
  });

  it('shows no board for a room whose tabs have no size', () => {
    const replica = new ReaggieReplica();

    replica.adopt({ ...recordedRoom(), tabSize: undefined });

    expect(replica.problem).toBe('cut');
    expect(replica.snapshot(1)).toMatchObject({ hasBoard: false, puzzles: [], pieces: [] });
  });

  it('has the table lie where Reaggie has its board, about the same middle', () => {
    const replica = new ReaggieReplica();
    const room = recordedRoom();

    replica.adopt(room);

    const { tablew, tableh, tablex, tabley } = replica.table!;
    const corner = replica.toBoard(0, 0);
    const far = replica.toBoard(room.boardWidth, room.boardHeight);

    expect((tablex / 100) * replica.board.width).toBeCloseTo(corner.x, 6);
    expect((tabley / 100) * replica.board.height).toBeCloseTo(corner.y, 6);
    expect((tablew / 100) * replica.board.width).toBeCloseTo(far.x - corner.x, 6);
    expect((tableh / 100) * replica.board.height).toBeCloseTo(far.y - corner.y, 6);
  });

  it('has the table grow to the right and down, and nothing on it move', () => {
    const replica = new ReaggieReplica();
    const room = recordedRoom();

    replica.adopt(room);

    const before = { ...replica.table! };
    const middle = replica.toBoard(500, 400);

    expect(replica.update({ boardWidth: room.boardWidth * 1.5, boardHeight: room.boardHeight })).toBe(true);
    expect(replica.toBoard(500, 400)).toEqual(middle);
    expect(replica.toRoom(middle.x, middle.y).x).toBeCloseTo(500, 6);
    expect(replica.table!.tablex).toBeCloseTo(before.tablex, 6);
    expect(replica.table!.tabley).toBeCloseTo(before.tabley, 6);
    expect(replica.table!.tablew).toBeCloseTo(before.tablew * 1.5, 6);
    expect(replica.table!.tableh).toBeCloseTo(before.tableh, 6);

    replica.adopt({ ...room, boardWidth: room.boardWidth * 1.5 }, undefined, true);

    expect(replica.toBoard(500, 400)).toEqual(middle);
  });

  describe('the back of a puzzle whose pieces turn over', () => {
    const puzzleWith = (sides: Partial<ReaggieRoom['sets'][number]>) => {
      const replica = new ReaggieReplica();
      const room = recordedRoom();
      const { xf: _, ...set } = room.sets[0];

      replica.adopt(
        { ...room, flipping: true, sets: [{ ...set, image: 'a.png', ...sides }] },
        image => image,
      );

      return replica.puzzles[0];
    };

    it('has the picture of the front in a room from before backs', () => {
      expect(puzzleWith({})).toMatchObject({ picture: 'a.png', back: { picture: 'a.png' } });
      expect(puzzleWith({ image: 'a.mp4' })).toMatchObject({ moves: true, back: { moves: true } });
    });

    it('has a picture of its own, or none where there is none to turn to', () => {
      expect(puzzleWith({ image2: 'b.png' }).back?.picture).toContain('b.png');
      expect(puzzleWith({ xf: [1, 0, 0, 0, 1, 0] }).back).toBeUndefined();
    });
  });

  describe('a group that is turned and flipped', () => {
    const lying = (rot: number, f: boolean) => {
      const replica = new ReaggieReplica();
      const room = { ...recordedRoom(), rotation: true, flipping: true };

      room.groups = [
        { id: 1, ids: [0], indices: [0, 1, 6], set: 0, x: 2000, y: 1500, rot, f },
        ...room.groups.filter(group => !group.indices.some(index => [0, 1, 6].includes(index))),
      ];
      replica.adopt(room);

      return replica;
    };

    it.each([
      [0, false],
      [1, false],
      [2, true],
      [3, true],
    ])('lies as one lump about its middle, turned %i, flipped %s', (rot, f) => {
      const replica = lying(rot, f);
      const placements = replica.placementsOf(replica.group(1)!);
      const pieces = piecesAt(
        replica,
        placements.concat(replica.snapshot(1).pieces.map(p => ({ pieceId: p.id, ...p }))),
      );

      for (const piece of pieces) {
        const placement = placements.find(({ pieceId }) => pieceId === piece.id);

        if (!placement) continue;

        piece.x = placement.x;
        piece.y = placement.y;
        piece.turn = placement.turn as 0;
        piece.flipped = !!placement.flipped;
      }

      const [a, b, c] = [pieceOf(pieces, 0, 0), pieceOf(pieces, 0, 1), pieceOf(pieces, 1, 0)];
      const middle = middleOf([a, b, c]);
      const center = replica.toBoard(2000, 1500);

      expect(isJoined(a, b)).toBe(true);
      expect(isJoined(a, c)).toBe(true);
      expect(middle.x).toBeCloseTo(center.x, 6);
      expect(middle.y).toBeCloseTo(center.y, 6);

      const spot = replica.spotFrom(replica.group(1)!, {
        pieceId: b.id,
        x: b.x + 10,
        y: b.y,
        turn: b.turn,
        flipped: b.flipped,
      });

      expect(spot.rot).toBe(rot);
      expect(spot.f).toBe(f);
      expect(replica.toBoard(spot.x, spot.y).x).toBeCloseTo(center.x + 10, 6);
      expect(spot.y).toBeCloseTo(1500, 6);
    });
  });

  it('cuts a Voronoi set into the cells of its sites, each piece by its site', () => {
    const replica = new ReaggieReplica();
    const room = recordedRoom();
    const sites: [number, number][] = [
      [150, 110],
      [420, 90],
      [680, 200],
      [200, 340],
      [560, 370],
    ];

    replica.adopt({
      ...room,
      sets: [{ ...room.sets[0], cols: 1, rows: 1, count: sites.length, sites }],
      groups: sites.map((_, index) => ({
        id: index,
        ids: [index],
        indices: [index],
        set: 0,
        x: 500 + index * 400,
        y: 700,
      })),
    });

    expect(replica.problem).toBeUndefined();
    expect(replica.puzzles[0]).toMatchObject({ rows: 1, cols: 5, cells: 5, pieceAspect: 1 });
    expect(replica.snapshot(1).pieces).toHaveLength(5);

    const [first, second] = [replica.group(0)!, replica.group(1)!];
    const cut = replica.cuts[0] as CellCut;
    const [corner] = replica.placementsOf(first);
    const lying = cutBoardOf(replica).find(piece => piece.id === 'p-0-0')!;
    const point = replica.toBoard(first.x, first.y);

    expect(corner.x - lying.within![0] + (sites[0][0] * cut.width) / 800).toBeCloseTo(point.x, 6);
    expect(corner.y - lying.within![1] + (sites[0][1] * cut.height) / 450).toBeCloseTo(point.y, 6);

    const join = replica.joined(first, second);

    expect(replica.touching(first)).toEqual([]);

    replica.merge(0, 1, join.x, join.y);

    const placements = replica.placementsOf(replica.group(1)!);
    const pieces = cutBoardOf(replica);
    const at = (id: string) => ({
      ...pieces.find(piece => piece.id === id)!,
      ...placements.find(p => p.pieceId === id)!,
    });

    expect(isJoined(at('p-0-0') as Piece, at('p-0-1') as Piece)).toBe(true);
  });

  it('shows a hidden group as a piece far off the board', () => {
    const replica = new ReaggieReplica();
    const room = recordedRoom();

    room.groups[3] = { ...room.groups[3], x: 0xdeadc0de, y: 0xdeadc0de };
    replica.adopt(room);

    expect(replica.problem).toBeUndefined();
    expect(replica.snapshot(1).pieces).toHaveLength(24);
  });
});

describe('a room that mixes piece sizes', () => {
  it('shows every puzzle at one scale, so that a piece moves as far here as there', () => {
    const replica = new ReaggieReplica();
    const room = recordedRoom();
    const [set] = room.sets;

    replica.adopt({
      ...room,
      sets: [set, { ...set, cols: 3, rows: 2 }],
      groups: [
        ...room.groups,
        ...Array.from({ length: 6 }, (_, index) => ({
          id: 100 + index,
          ids: [index],
          indices: [index],
          set: 1,
          x: 400 * index,
          y: 900,
        })),
      ],
    });

    expect(replica.problem).toBeUndefined();

    const pieces = cutBoardOf(replica);
    const small = pieces.find(piece => piece.puzzle === 0)!;
    const large = pieces.find(piece => piece.puzzle === 1)!;

    expect(large.h).toBeCloseTo(100, 6);
    expect(small.h).toBeCloseTo(50, 6);
    expect(small.side).toBeCloseTo(Math.min(small.w, small.h), 6);

    const apart = replica.toBoard(400, 0).x - replica.toBoard(0, 0).x;

    expect(apart).toBeCloseTo((400 * large.h) / (set.height / 2), 6);
    expect(apart).toBeCloseTo((400 * small.h) / (set.height / 4), 6);
  });

  it('tells which pieces others moved while the room was away, and no others', () => {
    const replica = new ReaggieReplica();
    const room = recordedRoom();
    const [moved, ...rest] = room.groups;

    replica.adopt(room);
    expect(replica.snapshot(1).pieces.every(({ sequence }) => sequence === 0)).toBe(true);

    const later = { ...room, groups: [{ ...moved, x: moved.x + 40 }, ...rest] };

    replica.adopt(later);
    expect(replica.snapshot(5).pieces.every(({ sequence }) => sequence === 0)).toBe(true);

    replica.adopt(room);
    replica.adopt(later, undefined, true);

    const theirs = new Set(replica.pieceIdsOf(replica.group(moved.id)!));

    for (const { id, sequence } of replica.snapshot(9).pieces) expect(sequence).toBe(theirs.has(id) ? 9 : 0);
    for (const { pieceId, sequence } of replica.changes(-1, 9).events)
      expect(sequence).toBe(theirs.has(pieceId) ? 9 : 0);
  });
});
