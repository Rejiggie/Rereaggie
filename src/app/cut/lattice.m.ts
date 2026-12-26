import { Cut, CutSettings, defaultCutSettings, Nub, VertexOffset } from 'rejiggie-client/tabletop/cut/cut.m';
import { ReaggieRoom, ReaggieSet } from '../transport/frames.s';
import { ReaggieRandom } from './prng.m';

interface Corner {
  x: number;
  y: number;
}

interface PieceSides {
  top?: Nub;
  right?: Nub;
  bottom?: Nub;
  left?: Nub;
  tl: Corner;
  tr: Corner;
  bl: Corner;
  br: Corner;
}

/** Read with a unary plus: null is 0 and a missing value NaN. */
export interface ReaggieCutRules {
  seed: number;
  tabSize: number;
  jitter: number;
  cornerJitter: number;
  fakeEdge: boolean;
  zigzag: boolean;
  noEdge: boolean;
}

export function cutRulesOf(room: ReaggieRoom): ReaggieCutRules {
  return {
    seed: room.seed,
    tabSize: Number(room.tabSize),
    jitter: Number(room.jitter),
    cornerJitter: Number(room.cornerJitter),
    fakeEdge: !!room.fakeEdge,
    zigzag: !!room.zigzag,
    noEdge: !!room.noedge,
  };
}

const emptyCut: Cut = {
  rows: 0,
  cols: 0,
  settings: defaultCutSettings,
  vertices: [],
  horizontal: [],
  vertical: [],
};

export function reaggieCuts(sets: readonly ReaggieSet[], rules: ReaggieCutRules): Cut[] {
  const roomRandom = new ReaggieRandom(rules.seed);

  return sets.map(set => {
    if (set.sites?.length) return emptyCut;

    const random = new ReaggieRandom(set.seed === undefined ? roomRandom.state : (set.seed as number));
    const pieces = cutPieces(set.cols, set.rows, rules, random);

    roomRandom.state = random.state;

    return latticeCut(set.cols, set.rows, rules, pieces);
  });
}

function cutPieces(cols: number, rows: number, rules: ReaggieCutRules, random: ReaggieRandom): PieceSides[] {
  const pieces: PieceSides[] = [];

  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++) pieces.push(pieceSides(random, pieces, col, row, cols, rows, rules));

  return pieces;
}

function latticeCut(cols: number, rows: number, rules: ReaggieCutRules, pieces: readonly PieceSides[]): Cut {
  const at = (row: number, col: number) => pieces[row * cols + col];

  const vertices: VertexOffset[] = [];

  for (let row = 0; row <= rows; row++) {
    for (let col = 0; col <= cols; col++) {
      const corner =
        row < rows
          ? col < cols
            ? at(row, col).tl
            : at(row, col - 1).tr
          : col < cols
            ? at(row - 1, col).bl
            : at(row - 1, col - 1).br;

      vertices.push({ dx: corner.x, dy: corner.y });
    }
  }

  const horizontal: (Nub | undefined)[] = [];

  for (let line = 0; line <= rows; line++)
    for (let col = 0; col < cols; col++)
      horizontal.push(line < rows ? at(line, col).top : at(rows - 1, col).bottom);

  const vertical: (Nub | undefined)[] = [];

  for (let row = 0; row < rows; row++)
    for (let line = 0; line <= cols; line++)
      vertical.push(line < cols ? at(row, line).left : at(row, cols - 1).right);

  const settings: CutSettings = { ...defaultCutSettings, tabSize: rules.tabSize };

  return { rows, cols, settings, vertices, horizontal, vertical, stretched: true };
}

function pieceSides(
  random: ReaggieRandom,
  previous: readonly PieceSides[],
  col: number,
  row: number,
  cols: number,
  rows: number,
  rules: ReaggieCutRules,
): PieceSides {
  const previousCol = previous[col - 1 + row * cols] as PieceSides | undefined;
  const previousRow = previous[col + (row - 1) * cols] as PieceSides | undefined;

  const isTopEdge = row === 0;
  const isLeftEdge = col === 0;
  const isRightEdge = col === cols - 1;
  const isBottomEdge = row === rows - 1;
  const isEdge = isLeftEdge || isRightEdge || isTopEdge || isBottomEdge;

  const fakeEdges = rules.fakeEdge;
  const spread = !isNaN(rules.cornerJitter) ? rules.cornerJitter * 12.5 : 1;
  const tenth = (scale = 1) => random.nextInterval(-scale / 10, scale / 10);

  const rx = tenth(spread);
  const ry = tenth(spread);
  const fakeChance = 0.03;

  let fakeX = !isEdge && fakeEdges && rx > fakeChance;
  let fakeY = !isEdge && fakeEdges && ry > fakeChance;

  if (!isEdge) {
    if (!previousRow?.bottom || row === rows - 2) fakeY = false;
    if (!previousCol?.right || col === cols - 2) fakeX = false;
  }

  let top = isTopEdge ? undefined : previousRow?.bottom;
  let bottom = isBottomEdge || fakeY ? undefined : nub(random, rules, previousCol?.bottom, isLeftEdge);
  let left = isLeftEdge ? undefined : previousCol?.right;
  let right = isRightEdge || fakeX ? undefined : nub(random, rules, previousRow?.right, false);

  if (rules.noEdge) {
    top ??= nub(random, rules, undefined, false);
    bottom ??= nub(random, rules, undefined, false);
    left ??= nub(random, rules, undefined, false);
    right ??= nub(random, rules, undefined, false);
  }

  const zero: Corner = { x: 0, y: 0 };
  const alongX = (): Corner => ({ x: tenth() * spread, y: 0 });
  const alongY = (): Corner => ({ x: 0, y: tenth() * spread });

  // The corners are evaluated in the order of the random draws: tl, tr, bl, br.
  const tl = isLeftEdge ? (isTopEdge ? zero : (previousRow?.bl ?? zero)) : (previousCol?.tr ?? zero);
  const tr = isTopEdge ? (isRightEdge ? zero : fakeEdges ? zero : alongX()) : (previousRow?.br ?? zero);
  const bl = isLeftEdge ? (isBottomEdge ? zero : fakeEdges ? zero : alongY()) : (previousCol?.br ?? zero);
  const br = isRightEdge
    ? isBottomEdge
      ? zero
      : fakeEdges
        ? zero
        : alongY()
    : isBottomEdge
      ? fakeEdges
        ? zero
        : alongX()
      : { x: fakeEdges ? 0 : tenth(spread), y: fakeEdges ? 0 : tenth(spread) };

  return { top, right, bottom, left, tl, tr, bl, br };
}

export function nub(
  random: ReaggieRandom,
  rules: ReaggieCutRules,
  previous: Nub | undefined,
  isLeftEdge: boolean,
): Nub {
  let flip = random.next() > 0.5;

  if (rules.zigzag && previous && !isLeftEdge) flip = !previous.flip;

  const min = -rules.jitter;
  const max = 0.9 * rules.jitter;

  return {
    flip,
    leadBow: random.nextInterval(min, max),
    slide: random.nextInterval(min, max),
    depth: random.nextInterval(min, max),
    flare: random.nextInterval(min, max),
    trailBow: random.nextInterval(min, max),
  };
}
