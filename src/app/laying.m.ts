import { pieceMapOf } from 'rejiggie-client/scripts/board-scripts.m';
import { isAfter, partColor, piecesOf, restPart, Scripted } from 'rejiggie-client/scripts/parts.m';
import { spreadSizes } from 'rejiggie-client/scripts/spread.m';
import { OpeningDeal } from 'rejiggie-client/sent-pictures/opening-deal.m';
import { Puzzle } from 'rejiggie-client/shapes/hub.s';
import { cellFrame, cellSide, sitesOf } from 'rejiggie-client/tabletop/cut/cells.m';
import { CutPoint as Point } from 'rejiggie-client/tabletop/cut/cut.m';
import { lumpsOf } from 'rejiggie-client/tabletop/piece/join.m';
import { cutBoard, footprintOf, originOf, Piece } from 'rejiggie-client/tabletop/piece/piece.m';
import { LaidPuzzle, ReaggieBag, awaitedIn, reachOf } from './making.m';

export function laidOf(
  { puzzles, placements }: Pick<OpeningDeal, 'puzzles' | 'placements'>,
  scripts: readonly (Scripted | undefined)[],
): LaidPuzzle[] {
  const spots = new Map(placements.map(placement => [placement.pieceId, placement]));
  const sizes = spreadSizes(puzzles);
  const scale = Math.min(
    ...puzzles.map((puzzle, at) => (footprintOf(puzzle).height * cellSide) / sizes[at].height),
  );
  const pieces = puzzles.map((): Piece[] => []);

  for (const piece of cutBoard({ roomId: '', puzzles, cutSeed: 1 }).pieces) {
    const { x, y } = spots.get(piece.id) ?? piece;

    pieces[piece.puzzle][piece.at] = { ...piece, x, y };
  }

  return puzzles.map((puzzle, at) => {
    const sites = puzzle.cells ? siteOffsets(puzzle, puzzle.cells) : undefined;
    const bags = lumped(bagsOf(scripts[at], puzzle), pieces[at]);
    const places = pieces[at].map((piece, index) => anchorOf(piece, sites?.[index]));

    for (const { pieces: joined, presolved } of bags) if (presolved) center(joined, pieces[at], places);

    return {
      width: puzzle.width,
      height: puzzle.height,
      cols: puzzle.cols,
      rows: puzzle.rows,
      ...(puzzle.cells ? { sites: sitesIn(puzzle, puzzle.cells) } : {}),
      bags,
      places: places.map(([x, y]): Point => [rounded(x / scale, 100), rounded(y / scale, 100)]),
    };
  });
}

const rounded = (value: number, parts: number) => Math.round(value * parts) / parts;

function siteOffsets(puzzle: Puzzle, cells: number): Point[] {
  const scale = puzzle.pieceScale ?? 1;

  return sitesOf(originOf('', puzzle), puzzle, cells).map(([x, y]): Point => [x * scale, y * scale]);
}

function sitesIn(puzzle: Puzzle, cells: number): Point[] {
  const { width } = cellFrame(cells, puzzle.width, puzzle.height);
  const scale = puzzle.width / (width * cellSide);

  return sitesOf(originOf('', puzzle), puzzle, cells).map(([x, y]): Point => [
    Math.min(puzzle.width, rounded(x * scale, 1000)),
    Math.min(puzzle.height, rounded(y * scale, 1000)),
  ]);
}

function anchorOf({ x, y, w, h, within }: Piece, site?: Point): Point {
  return site && within ? [x - within[0] + site[0], y - within[1] + site[1]] : [x + w / 2, y + h / 2];
}

/** Moves the places of joined pieces, as the server puts the middle of those where the middle of the lump goes. */
function center(joined: readonly number[], pieces: readonly Piece[], places: Point[]) {
  const move = [0, 1].map(axis => {
    const size = axis ? 'h' : 'w';
    const [least, most] = reachOf(joined.map(at => places[at][axis]));
    const [start] = reachOf(joined.map(at => places[at][axis] - pieces[at][size] / 2));
    const [, end] = reachOf(joined.map(at => places[at][axis] + pieces[at][size] / 2));

    return (start + end - least - most) / 2;
  });

  for (const at of joined) places[at] = [places[at][0] + move[0], places[at][1] + move[1]];
}

function bagsOf(scripted: Scripted | undefined, puzzle: Puzzle): ReaggieBag[] {
  const map = pieceMapOf(puzzle);

  if (!scripted)
    return [
      bagOf(
        restPart,
        Array.from({ length: map.count }, (_, piece) => piece),
      ),
    ];

  const pieces = piecesOf(scripted, map);

  return scripted.parts.flatMap(({ id, after }): ReaggieBag[] => {
    const own = pieces.get(id) ?? [];
    const waits = after !== undefined && !!pieces.get(after)?.length && !isAfter(scripted, after, id);

    return own.length ? [{ ...bagOf(id, own), ...(waits ? { hiddenUntil: after } : {}) }] : [];
  });
}

const bagOf = (id: number, pieces: number[]): ReaggieBag => ({
  id,
  name: id === restPart ? 'Default Bag' : `Bag ${id}`,
  color: partColor(id),
  pieces,
  presolved: false,
});

/**
 * Gives every lump a bag of its own, as the server joins whole bags only. A bag that another waits for stays one, as
 * it waits for a single bag.
 */
function lumped(bags: readonly ReaggieBag[], pieces: readonly Piece[]): ReaggieBag[] {
  const awaited = awaitedIn(bags);
  const isAlone = ({ id, hiddenUntil }: ReaggieBag) => awaited.has(id) || hiddenUntil !== undefined;
  const together = bags.filter(bag => !isAlone(bag));
  let last = Math.max(...bags.map(({ id }) => id));

  return [...bags.filter(isAlone).map(bag => [bag]), ...(together.length ? [together] : [])].flatMap(zone => {
    const own = zone.flatMap(bag => bag.pieces).map(at => pieces[at]);
    const lumps = lumpsOf(own, own).flatMap(lump => (lump.length > 1 ? [lump.map(({ at }) => at)] : []));
    const [first] = zone;

    if (awaited.has(first.id)) return [{ ...first, presolved: lumps[0]?.length === first.pieces.length }];

    const joined = new Set(lumps.flat());
    const loose = zone.map(bag => ({ ...bag, pieces: bag.pieces.filter(piece => !joined.has(piece)) }));

    return [
      ...loose.filter(bag => bag.pieces.length),
      ...lumps.map((lump): ReaggieBag => {
        const { color, hiddenUntil } = zone.find(bag => bag.pieces.includes(lump[0]))!;

        return {
          ...bagOf(++last, lump),
          color,
          presolved: true,
          ...(hiddenUntil === undefined ? {} : { hiddenUntil }),
        };
      }),
    ];
  });
}
