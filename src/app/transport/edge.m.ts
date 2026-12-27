import type { Point } from 'rejiggie-client/shapes/plane.s';
import type { ReaggieGroup, ReaggieRoom, ReaggieSet } from './frames.s';

interface Size {
  w: number;
  h: number;
}

type Board = Pick<ReaggieRoom, 'boardWidth' | 'boardHeight' | 'sets'>;
type Lump = Pick<ReaggieGroup, 'set' | 'indices'>;

const nearest = new WeakMap<object, Float64Array>();
const sizes = new WeakMap<object, Size & { set: ReaggieSet; count: number }>();

/** Where their server lays the middle of a group that is put there: no nearer to the edge of the board than half its size. */
export function keptOnBoard(room: Board, group: Lump, to: Point, rot: number): Point {
  const set = room.sets[group.set];

  if (!set) return { x: to.x, y: to.y };

  const { w, h } = sizeOf(set, group);
  const isAside = rot === 1 || rot === 3;

  return {
    x: keptWithin(to.x, isAside ? h : w, room.boardWidth),
    y: keptWithin(to.y, isAside ? w : h, room.boardHeight),
  };
}

/** The least their server lets a board shrink to: the widest and the highest group still fit on it. */
export function leastBoard(room: Board, groups: Iterable<Lump & Pick<ReaggieGroup, 'rot'>>): Size {
  const least = { w: 1, h: 1 };

  for (const group of groups) {
    const set = room.sets[group.set];

    if (!set) continue;

    const { w, h } = sizeOf(set, group);
    const isAside = group.rot === 1 || group.rot === 3;

    least.w = Math.max(least.w, isAside ? h : w);
    least.h = Math.max(least.h, isAside ? w : h);
  }

  return least;
}

/** How much wider and higher the board has to be for these places, with the margin the room began with. */
export function lackingFor(
  { boardWidth, boardHeight }: Pick<Board, 'boardWidth' | 'boardHeight'>,
  places: readonly Point[],
  began: readonly Point[],
): Size {
  const lacking = (board: number, along: (at: Point) => number) =>
    places.length
      ? Math.max(0, Math.ceil(spanOf(places.map(along)).most + spanOf(began.map(along)).least - board))
      : 0;

  return { w: lacking(boardWidth, ({ x }) => x), h: lacking(boardHeight, ({ y }) => y) };
}

/** Places travel as 32-bit floats, and a join is put back from even a rounding beyond the edge. */
function keptWithin(at: number, size: number, board: number): number {
  if (size >= board) return board / 2;

  const [least, most] = [size / 2, board - size / 2];
  const sent = Math.fround(at);

  if (sent < least) return roundedInward(least, 1);
  if (sent > most) return roundedInward(most, -1);

  return at;
}

function roundedInward(edge: number, inward: 1 | -1): number {
  const rounded = Math.fround(edge);

  return (rounded - edge) * inward >= 0 ? rounded : Math.fround(edge * (1 + inward * 2 ** -23));
}

function sizeOf(set: ReaggieSet, group: Lump): Size {
  if (group.indices.length === 1 && !set.sites?.length) return cellOf(set);

  const known = sizes.get(group);

  if (known?.set === set && known.count === group.indices.length) return known;

  const size = set.sites?.length
    ? sizeOfCells(set, set.sites, group.indices)
    : sizeOfGrid(set, group.indices);

  sizes.set(group, { ...size, set, count: group.indices.length });

  return size;
}

function sizeOfGrid(set: ReaggieSet, indices: readonly number[]): Size {
  const cols = spanOf(indices.map(index => index % set.cols));
  const rows = spanOf(indices.map(index => Math.floor(index / set.cols)));

  const cell = cellOf(set);

  return { w: (cols.most - cols.least + 1) * cell.w, h: (rows.most - rows.least + 1) * cell.h };
}

function cellOf(set: ReaggieSet): Size {
  return { w: set.pieceWidth || set.width / set.cols, h: set.pieceHeight || set.height / set.rows };
}

function sizeOfCells(
  set: ReaggieSet,
  sites: readonly (readonly number[])[],
  indices: readonly number[],
): Size {
  const cells = indices.filter(index => sites[index]);

  if (!cells.length) return { w: 1, h: 1 };

  const distances = nearestOf(set, sites);
  const half = spanOf(cells.map(index => distances[index])).least / 2;
  const x = spanOf(cells.map(index => sites[index][0] * (set.width / set.imageWidth)));
  const y = spanOf(cells.map(index => sites[index][1] * (set.height / set.imageHeight)));

  return {
    w: x.most - x.least + Math.min(half, x.least) + Math.min(half, set.width - x.most),
    h: y.most - y.least + Math.min(half, y.least) + Math.min(half, set.height - y.most),
  };
}

function spanOf(values: readonly number[]): { least: number; most: number } {
  let [least, most] = [Infinity, -Infinity];

  for (const value of values) {
    if (value < least) least = value;
    if (value > most) most = value;
  }

  return { least, most };
}

function nearestOf(set: ReaggieSet, sites: readonly (readonly number[])[]): Float64Array {
  const known = nearest.get(sites);

  if (known) return known;

  const [scaleX, scaleY] = [set.width / set.imageWidth, set.height / set.imageHeight];
  const spots = sites
    .map(([x, y], index) => ({ index, x: x * scaleX, y: y * scaleY }))
    .sort((one, other) => one.x - other.x);
  const alone = Math.sqrt((set.width * set.height) / sites.length) || 1;
  const distances = new Float64Array(sites.length);

  spots.forEach((spot, at) => {
    let best = Infinity;

    for (const step of [-1, 1])
      for (let next = at + step; next >= 0 && next < spots.length; next += step) {
        const across = (spots[next].x - spot.x) ** 2;

        if (across >= best) break;

        const apart = across + (spots[next].y - spot.y) ** 2;

        if (apart > 0 && apart < best) best = apart;
      }

    distances[spot.index] = best < Infinity ? Math.sqrt(best) : alone;
  });

  nearest.set(sites, distances);

  return distances;
}
