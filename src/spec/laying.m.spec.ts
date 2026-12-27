import { changed, painted, Scripted, withPart } from 'rejiggie-client/scripts/parts.m';
import { sprayScript } from 'rejiggie-client/scripts/spray.m';
import { scriptedAs, wayScript } from 'rejiggie-client/scripts/ways.m';
import { PiecePlacement, Puzzle } from 'rejiggie-client/shapes/hub.s';
import { createSeededRandom } from 'rejiggie-client/shared/helpers';
import { cutBoard, footprintOf, Piece } from 'rejiggie-client/tabletop/piece/piece.m';
import { LaidPuzzle, fieldsOf, newReaggieRoom } from '../app/making.m';
import { outOfSight, soloRoomOf } from '../app/solo/solo.m';
import { ReaggieRoom } from '../app/transport/frames.s';
import { ReaggieReplica, isHidden } from '../app/transport/replica.m';
import { fakeDraft, picture, sentFor } from './fake-draft';

interface Posted {
  bags: { id: number; pieces: number[]; presolved: boolean; hiddenUntil?: number }[];
  positions: [number, number][];
  voronoiConfig?: { total: number; sites: [number, number][]; neighbors: number[][]; bboxes: number[][] };
  setConfig?: { cols: number; rows: number };
}

const layoutsIn = (fields: Record<string, string>) => JSON.parse(fields['layouts']) as Posted[];

function shownIn(fields: Record<string, string>) {
  const seeded = createSeededRandom(5);
  const pictures = fields['size'].split(';').map((_, at) => `${at}.png`);
  const { facts } = soloRoomOf(fields, { id: 'solo~1', madeAt: 1, pictures }, () => seeded(0, 1));
  const replica = new ReaggieReplica();

  replica.adopt(JSON.parse(JSON.stringify(facts)) as ReaggieRoom);

  return { replica, pieces: replica.snapshot(1).pieces };
}

function strayOf(
  { pieces, replica }: ReturnType<typeof shownIn>,
  [first]: readonly Puzzle[],
  placements: readonly PiecePlacement[],
): number {
  const scale = footprintOf(replica.puzzles[0]).height / footprintOf(first).height;
  const laid = new Map(placements.map(placement => [placement.pieceId, placement]));
  const moves = pieces.map(({ id, x, y }) => [x - laid.get(id)!.x * scale, y - laid.get(id)!.y * scale]);

  return Math.max(...moves.map(([x, y]) => Math.max(Math.abs(x - moves[0][0]), Math.abs(y - moves[0][1]))));
}

function studioOf(
  puzzles: readonly Puzzle[],
  change: (pieces: Piece[], find: Find) => void = () => undefined,
) {
  const random = createSeededRandom(11);
  const { pieces } = cutBoard({ roomId: 'studio', puzzles, cutSeed: 3 });
  const find: Find = (puzzle, at) => pieces.find(piece => piece.puzzle === puzzle && piece.at === at)!;

  for (const piece of pieces) Object.assign(piece, { x: random(-3000, 3000), y: random(-3000, 3000) });

  change(pieces, find);

  return pieces.map(({ id, x, y }): PiecePlacement => ({ pieceId: id, x, y }));
}

type Find = (puzzle: number, at: number) => Piece;

const join = (pieces: readonly Piece[], x: number, y: number) => {
  for (const piece of pieces) Object.assign(piece, { x: piece.homeX + x, y: piece.homeY + y });
};

describe('a room made in the studio', () => {
  const several = [
    picture(),
    picture({ picture: 'two', width: 300, height: 900, pieceTarget: 60 }),
    picture({ picture: 'three', width: 1200, height: 1200, pieceTarget: 9, pieceAspect: 2 }),
  ];

  it.each([
    ['one puzzle', [picture()], false],
    ['several of other sizes', several, false],
    ['irregular pieces', [picture()], true],
    ['several with irregular pieces', several, true],
    ['one of them with irregular pieces', [several[0], { ...several[1], voronoi: true }], false],
  ])('lies as it did there: %s', async (_, staged, voronoi) => {
    const fake = fakeDraft(staged);

    fake.draft.voronoi = voronoi;

    const puzzles = fake.draft.puzzles();
    const placements = studioOf(puzzles);

    fake.draft.keepPlacements(placements);

    const shown = shownIn(await sentFor(fake));

    expect(shown.replica.problem).toBeUndefined();
    expect(shown.pieces).toHaveLength(placements.length);
    expect(strayOf(shown, puzzles, placements)).toBeLessThan(0.1);
  });

  it.each([false, true])('keeps what was joined by hand joined, irregular: %s', async voronoi => {
    const fake = fakeDraft([picture(), picture({ picture: 'two' })]);

    fake.draft.voronoi = voronoi;

    const puzzles = fake.draft.puzzles();
    const placements = studioOf(puzzles, (_, find) => {
      const first = find(0, 7);

      join([first, ...first.neighbors.filter(at => at >= 0).map(at => find(0, at))], 5000, -700);
      join(
        [
          find(1, 0),
          find(
            1,
            find(1, 0).neighbors.find(at => at >= 0)!,
          ),
        ],
        -4000,
        900,
      );
    });

    fake.draft.keepPlacements(placements);

    const fields = await sentFor(fake);
    const shown = shownIn(fields);
    const joined = shown.replica.groups().filter(({ indices }) => indices.length > 1);

    expect(joined.map(({ set }) => set).sort()).toEqual([0, 1]);
    expect(joined.find(({ set }) => set === 0)!.indices).toContain(7);
    expect(strayOf(shown, puzzles, placements)).toBeLessThan(0.1);

    for (const { bags, positions } of layoutsIn(fields))
      expect(bags.flatMap(bag => bag.pieces).sort((a, b) => a - b)).toEqual(positions.map((__, at) => at));
  });

  it('is laid out by its layout where nothing was moved', async () => {
    const fake = fakeDraft([picture(), picture({ picture: 'two' })]);

    fake.draft.chooseLayout('pile');

    const spread = (layouts: Posted[]) =>
      Math.max(...layouts[0].positions.map(([x]) => x)) - Math.min(...layouts[0].positions.map(([x]) => x));
    const pile = layoutsIn(await sentFor(fake));

    expect(new Set(pile.flatMap(({ positions }) => positions.map(String))).size).toBe(48);

    fake.draft.staged = [picture(), picture({ picture: 'two' })];
    fake.draft.chooseLayout('ring');
    expect(spread(pile)).toBeLessThan(spread(layoutsIn(await sentFor(fake))));
  });

  it('sends irregular pieces with their neighbors and boxes around middles inside the picture', async () => {
    const fake = fakeDraft();

    fake.draft.voronoi = true;

    const fields = await sentFor(fake);
    const { total, sites, neighbors, bboxes } = layoutsIn(fields)[0].voronoiConfig!;

    expect(fields['pieces']).toBe(`${total}`);
    expect(fields).not.toHaveProperty('voronoi');
    expect([sites, neighbors, bboxes].map(({ length }) => length)).toEqual([total, total, total]);

    for (const [at, [x, y]] of sites.entries()) {
      const [left, top, right, bottom] = bboxes[at];

      expect(x >= 0 && x <= 800 && y >= 0 && y <= 450).toBe(true);
      expect(left < 0 && top < 0 && right > 0 && bottom > 0).toBe(true);
      for (const other of neighbors[at]) expect(neighbors[other]).toContain(at);
    }
  });

  it('is cut around the centers that were sprayed by hand', async () => {
    const fake = fakeDraft();
    const sprayed: [number, number][] = [
      [0.2, 0.25],
      [0.7, 0.3],
      [0.45, 0.6],
      [0.15, 0.85],
      [0.85, 0.8],
    ];

    fake.draft.voronoi = true;
    fake.draft.chooseCenters(sprayScript(sprayed));

    const { total, sites } = layoutsIn(await sentFor(fake))[0].voronoiConfig!;

    expect(total).toBe(sprayed.length);
    for (const [x, y] of sprayed)
      expect(Math.min(...sites.map(([left, top]) => Math.hypot(left - x * 800, top - y * 450)))).toBeLessThan(
        2,
      );
  });

  it('is cut in the shape of the back where the front is fitted to it', async () => {
    const fake = fakeDraft([picture(), picture({ picture: 'two', width: 400, height: 400 })]);
    const shape = async () => {
      const [{ setConfig }] = layoutsIn(await sentFor(fake));

      return setConfig!.cols / setConfig!.rows;
    };

    fake.draft.flipping = true;
    expect(await shape()).toBeGreaterThan(1);

    fake.draft.staged = [picture(), picture({ picture: 'two', width: 400, height: 400 })];
    fake.draft.flipping = true;
    fake.draft.flips = { ...fake.draft.flips, fitted: 'front' };
    expect(await shape()).toBe(1);
  });

  it('mixes the pieces of all puzzles where that is asked for', async () => {
    const middles = async (mixes: boolean) => {
      const fake = fakeDraft([picture({ pieceTarget: 300 }), picture({ picture: 'two', pieceTarget: 300 })]);

      fake.draft.choose('mixsets', mixes);

      return layoutsIn(await sentFor(fake)).map(
        ({ positions }) => positions.reduce((sum, [x, y]) => sum + x + y, 0) / positions.length,
      );
    };
    const [apart, mixed] = [await middles(false), await middles(true)].map(([a, b]) => Math.abs(a - b));

    expect(mixed).toBeLessThan(apart / 3);
  });
});

describe('a room with very many irregular pieces', () => {
  const irregular = (count: number): LaidPuzzle => ({
    width: 1600,
    height: 900,
    cols: 1,
    rows: 1,
    sites: Array.from({ length: count }, (_, at) => [
      ((at % 160) + 0.5) * 10,
      (Math.floor(at / 160) + 0.5) * 5,
    ]),
    bags: [],
    places: [],
  });
  const shapesIn = (counts: number[], solo = false) =>
    layoutsIn(
      fieldsOf(
        { ...newReaggieRoom(), solo },
        counts.map(irregular),
        counts.map(() => picture()),
      ),
    ).map(({ voronoiConfig }) => ['neighbors', 'bboxes'].filter(key => key in voronoiConfig!).length);

  it('leaves their neighbors and boxes to the server above 25,000 in all', () => {
    expect(shapesIn([12_500, 12_500])).toEqual([2, 2]);
    expect(shapesIn([12_500, 12_501])).toEqual([0, 0]);
  });

  it('keeps them in a room to play alone', () => {
    expect(shapesIn([25_001], true)).toEqual([2]);
  });
});

describe('the scripts of a new room', () => {
  const made = async (scripted: Scripted, voronoi = false) => {
    const fake = fakeDraft([picture({ pieceTarget: 48 })]);

    fake.draft.voronoi = voronoi;
    fake.draft.layWith(scripted);

    return sentFor(fake);
  };
  const edges = scriptedAs('edges');

  it('put every piece in one bag and on a place, and leave the text out', async () => {
    const fields = await made(edges);
    const [{ bags, positions }] = layoutsIn(fields);

    expect(bags.flatMap(({ pieces }) => pieces).sort((a, b) => a - b)).toEqual(positions.map((_, at) => at));
    expect(bags.length).toBeGreaterThan(1);
    expect(positions.flat().every(Number.isFinite)).toBe(true);
    expect(JSON.stringify(fields)).not.toContain('function');
  });

  it('send the pieces that were painted as a bag of their own', async () => {
    const two = withPart(scriptedAs('pile'), wayScript('pile'));
    const left = painted(two, { cols: 12, rows: 12 }, [0, 0.5], { x: 0.5, y: 5 }, 1);
    const [{ bags, setConfig }] = layoutsIn(await made(left));
    const { cols } = setConfig!;

    expect(bags).toHaveLength(2);
    expect(bags[1].pieces.every(piece => piece % cols < cols / 2)).toBe(true);
    expect(bags[0].pieces.every(piece => piece % cols >= Math.floor(cols / 2))).toBe(true);
  });

  it.each([false, true])('send a joined part as one, irregular: %s', async voronoi => {
    const joined = changed(edges, 1, { isJoined: true });
    const fields = await made(joined, voronoi);
    const [{ bags }] = layoutsIn(fields);
    const whole = bags.filter(({ presolved }) => presolved);

    expect(whole).toHaveLength(1);
    expect(whole[0].pieces.length).toBeGreaterThan(10);
    expect(
      shownIn(fields)
        .replica.groups()
        .filter(({ indices }) => indices.length > 1),
    ).toHaveLength(1);
  });

  it('let a part wait for another, but never for itself through that one', async () => {
    const two = changed(edges, 0, { after: 1 });
    const hiding = async (scripted: Scripted) =>
      layoutsIn(await made(scripted))[0].bags.map(({ hiddenUntil }) => hiddenUntil);

    expect(await hiding(two)).toEqual([1, undefined]);
    expect(await hiding(changed(two, 1, { after: 0 }))).toEqual([undefined, undefined]);
  });

  it('keep a part whole that another waits for, whatever was joined in it by hand', async () => {
    const fake = fakeDraft([picture({ pieceTarget: 48 })]);

    fake.draft.layWith(changed(edges, 0, { after: 1 }));
    fake.draft.keepPlacements(
      studioOf(fake.draft.puzzles(), (_, find) => join([find(0, 0), find(0, 1), find(0, 2)], 400, 400)),
    );

    const [{ bags }] = layoutsIn(await sentFor(fake));

    expect(bags.map(({ presolved, hiddenUntil }) => [presolved, hiddenUntil])).toEqual([
      [false, 1],
      [false, undefined],
    ]);
  });

  it('keep a waiting part out of sight', async () => {
    const fields = await made(changed(edges, 0, { after: 1 }));
    const { replica } = shownIn(fields);
    const hidden = replica.groups().filter(isHidden);

    expect(hidden).toHaveLength(layoutsIn(fields)[0].bags[0].pieces.length);
    expect(hidden[0].x).toBe(outOfSight);
  });
});

describe('the pieces held back', () => {
  const heldIn = async (fake: ReturnType<typeof fakeDraft>, heldBack: number) => {
    fake.draft.heldBack = heldBack;

    const fields = await sentFor(fake);

    return { fields, held: JSON.parse(fields['censor'] ?? '[]') as number[] };
  };

  it('are so many of a single puzzle, at most half, and none of several', async () => {
    expect(new Set((await heldIn(fakeDraft(), 5)).held).size).toBe(5);
    expect((await heldIn(fakeDraft(), 99)).held).toHaveLength(12);
    expect((await heldIn(fakeDraft([picture(), picture()]), 5)).held).toEqual([]);
  });

  it('are loose ones, that no other part waits for', async () => {
    const fake = fakeDraft();
    const placements = studioOf(fake.draft.puzzles(), (_, find) => join([find(0, 0), find(0, 1)], 50, 60));

    fake.draft.keepPlacements(placements);

    const { fields, held } = await heldIn(fake, 99);
    const { replica } = shownIn(fields);
    const seen = replica.groups().filter(group => !isHidden(group));

    expect(held).toHaveLength(12);
    expect(seen.map(({ indices }) => indices)).toContainEqual([0, 1]);

    const waited = fakeDraft();

    waited.draft.layWith(changed(scriptedAs('edges'), 0, { after: 1 }));
    expect((await heldIn(waited, 5)).held).toEqual([]);
  });
});
