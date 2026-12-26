import { Cell, CellCut, cellsAround } from 'rejiggie-client/tabletop/cut/cells.m';
import { CutPoint as Point, defaultCutSettings, Nub } from 'rejiggie-client/tabletop/cut/cut.m';
import { ReaggieSet } from '../transport/frames.s';
import { ReaggieCutRules, nub } from './lattice.m';
import { ReaggieRandom } from './prng.m';

const tabSeed = 42_000;

export function reaggieCells(
  sites: readonly (readonly [number, number])[],
  set: Pick<ReaggieSet, 'imageWidth' | 'imageHeight' | 'width' | 'height'>,
  rules: ReaggieCutRules,
  width: number,
  height: number,
): CellCut {
  const random = new ReaggieRandom(tabSeed);
  const scaled = sites.map(
    ([x, y]) => [(x * width) / set.imageWidth, (y * height) / set.imageHeight] as const,
  );
  const cells: Cell[] = [];

  const keyOf = ([x, y]: Point) =>
    `${((x * set.width) / width).toFixed(3)},${((y * set.height) / height).toFixed(3)}`;

  for (const [at, { corners, neighbors }] of cellsAround(scaled, width, height).entries()) {
    const nubs = neighbors.map((across, side): Nub | undefined => {
      if (across < 0 || rules.tabSize === 0) return undefined;
      if (across < at) return cells[across].nubs[cells[across].neighbors.indexOf(at)];

      const drawn = nub(random, rules, undefined, false);
      const from = keyOf(corners[side]);
      const to = keyOf(corners[(side + 1) % corners.length]);

      return from < to ? drawn : { ...drawn, flip: !drawn.flip };
    });

    cells.push({ corners, neighbors, nubs });
  }

  return { settings: { ...defaultCutSettings, tabSize: rules.tabSize }, width, height, cells };
}
