import { DealtLayout } from 'rejiggie-client/layout-picker/layout-picker.m';
import { fileSizeOf, StagedPuzzle } from 'rejiggie-client/puzzle-picker/staged.m';
import { Scripted } from 'rejiggie-client/scripts/parts.m';
import { Script } from 'rejiggie-client/scripts/script.s';
import { cellsAround } from 'rejiggie-client/tabletop/cut/cells.m';
import { CutPoint as Point, CutSettings, defaultCutSettings } from 'rejiggie-client/tabletop/cut/cut.m';
import { FilmPace } from './film/film-time.m';

export const roomChoices = [
  'listable',
  'nsfw',
  'juke',
  'jukemusic',
  'jigchan',
  'scores',
  'votekick',
  'auth',
  'sd',
  'forceanon',
  'hidePreview',
  'nomultisel',
  'nolock',
  'norect',
  'nostack',
  'rotation',
  'flipping',
  'mixsets',
  'sticky',
  'rotting',
  'square',
  'voronoi',
] as const;

export type RoomChoice = (typeof roomChoices)[number];

export type StartFace = 'random' | 'front' | 'back';

export type SelfFlipping = 'off' | 'on' | 'only';

export type BackFit = 'pad' | 'crop' | 'stretch';

export interface FlippingRules {
  linked: boolean;
  start: StartFace;
  self: SelfFlipping;

  every: readonly number[];
  fit: BackFit;

  fitted: 'back' | 'front';
}

export type StagedReaggie = StagedPuzzle & { flips?: FlippingRules };

export const selfFlipLimits = { least: 2, most: 3600, count: 32 };

export interface NewReaggieRoom {
  solo?: boolean;
  name: string;

  titleSuffix?: string;

  address: string;
  tags: string[];

  key: string;
  choices: Readonly<Partial<Record<RoomChoice, boolean>>>;
  cut: CutSettings;
  flips: FlippingRules;

  films: Readonly<Record<string, FilmPace>>;

  heldBack: number;

  layout?: DealtLayout;
  scripted?: Scripted;

  centers?: Script;
}

export interface ReaggieBag {
  id: number;
  name: string;
  color: string;
  pieces: number[];
  presolved: boolean;

  hiddenUntil?: number;
}

export interface LaidPuzzle {
  width: number;
  height: number;
  cols: number;
  rows: number;

  sites?: readonly Point[];

  bags: ReaggieBag[];
  places: Point[];
}

export const nameLimit = 40;
export const addressLimit = 21;
export const keyLimit = 25;
export const tagLimit = 5;
export const tagLengthLimit = 15;

export const pieceLimits = { fewest: 3, usual: 25, most: 65535 };

export const newReaggieRoom = (): NewReaggieRoom => ({
  name: '',
  address: '',
  tags: [],
  key: '',
  choices: { listable: true, scores: true, votekick: true, nostack: true },
  cut: { ...defaultCutSettings },
  flips: { linked: false, start: 'random', self: 'off', every: [60], fit: 'pad', fitted: 'back' },
  films: {},
  heldBack: 0,
});

export const unevenPairs = () =>
  $localize`:@@jiggieNew.unevenPairs:jiggie.fun wants a back of the same size for every picture. Add those, or turn off flipping.`;

export function turnsAsOne({ linked, self }: FlippingRules): boolean {
  return linked || self === 'only';
}

export function withFlips(
  staged: readonly StagedReaggie[],
  index: number,
  flips?: FlippingRules,
): StagedReaggie[] {
  return staged.map((puzzle, at) => {
    if (at !== index) return puzzle;

    const { flips: _, ...rest } = puzzle;

    return flips ? { ...rest, flips } : rest;
  });
}

export function wholesOf(
  staged: readonly StagedReaggie[],
  { flipping, flips }: { flipping: boolean; flips: FlippingRules },
): readonly StagedReaggie[] {
  if (!flipping) return staged;

  return staged.map((puzzle, at) => {
    const back = at % 2 ? undefined : staged[at + 1];

    return back && (puzzle.flips ?? flips).fitted === 'front'
      ? { ...puzzle, width: back.width, height: back.height }
      : puzzle;
  });
}

export function secondsOf(text: string): number[] | undefined {
  const parts = text.split(/[\s,;]+/).filter(part => part);
  const seconds = parts.map(Number);
  const { least, most, count } = selfFlipLimits;

  return seconds.length &&
    seconds.length <= count &&
    seconds.every(value => Number.isInteger(value) && value >= least && value <= most)
    ? seconds
    : undefined;
}

export function neededBy(choice: RoomChoice, choices: NewReaggieRoom['choices']): RoomChoice | undefined {
  if (choice === 'square' && choices.voronoi) return 'voronoi';

  return (choice === 'jigchan' || choice === 'jukemusic') && !choices.juke ? 'juke' : undefined;
}

export function reachOf(values: readonly number[]): [number, number] {
  return values.reduce(
    ([least, most], value): [number, number] => [Math.min(least, value), Math.max(most, value)],
    [Infinity, -Infinity],
  );
}

export function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const order = [...items];

  for (let at = order.length - 1; at > 0; at--) {
    const other = Math.floor(random() * (at + 1));

    [order[at], order[other]] = [order[other], order[at]];
  }

  return order;
}

function voronoiOf({ width, height }: LaidPuzzle, sites: readonly Point[], isLight: boolean) {
  const cells = cellsAround(sites, width, height);
  const shapes = () => ({
    neighbors: cells.map(({ neighbors }) => [...new Set(neighbors.filter(across => across >= 0))]),
    bboxes: cells.map(({ corners }, at) => {
      const across = corners.map(([x]) => x - sites[at][0]);
      const down = corners.map(([, y]) => y - sites[at][1]);

      return [Math.min(...across), Math.min(...down), Math.max(...across), Math.max(...down)];
    }),
  });

  return {
    total: sites.length,
    seed: 42,
    sites,
    edges: cells.flatMap(({ neighbors }, at) => (neighbors.some(across => across < 0) ? [at] : [])),
    ...(isLight ? {} : shapes()),
  };
}

export function awaitedIn(bags: readonly ReaggieBag[]): ReadonlySet<number> {
  return new Set(bags.flatMap(({ hiddenUntil }) => hiddenUntil ?? []));
}

/** The places in the server's list of groups that can be held back: loose pieces that no part waits for or hides. */
function looseGroupsOf(bags: readonly ReaggieBag[]): { loose: number[]; count: number } {
  const awaited = awaitedIn(bags);
  const loose: number[] = [];
  let count = 0;

  for (const { id, pieces, presolved, hiddenUntil } of bags) {
    const isFree = !presolved && hiddenUntil === undefined && !awaited.has(id);

    if (isFree) loose.push(...pieces.map((_, at) => count + at));

    count += presolved ? 1 : pieces.length;
  }

  return { loose, count };
}

const mostShapedCells = 25_000;

function layoutOf(puzzle: LaidPuzzle, isLight: boolean) {
  const { cols, rows, sites, bags, places } = puzzle;

  return {
    bags,
    ...(sites ? { voronoiConfig: voronoiOf(puzzle, sites, isLight) } : { setConfig: { cols, rows } }),
    positions: places,
  };
}

function specsOf(staged: readonly StagedReaggie[], room: NewReaggieRoom) {
  const { flipping } = room.choices;
  const fronts = staged.flatMap((_, at) => (flipping && at % 2 ? [] : [at]));

  return fronts.map(front => {
    const back = flipping ? staged[front + 1] : undefined;
    const flips = staged[front].flips ?? room.flips;

    return {
      front,
      frontRot: staged[front].turns ?? 0,
      ...pacedAs('front', room.films[staged[front].picture ?? '']),
      fit: flips.fit,
      fitted: flips.fitted,
      ...(back
        ? {
            back: front + 1,
            backRot: back.turns ?? 0,
            ...pacedAs('back', room.films[back.picture ?? '']),
            startFace: flips.start === 'random' && turnsAsOne(flips) ? 'front' : flips.start,
            ...(flips.linked ? { linked: true } : {}),
            ...(flips.self === 'off' ? {} : { autoflip: flips.self, autoflipTimes: flips.every }),
          }
        : {}),
    };
  });
}

function pacedAs(side: 'front' | 'back', pace?: FilmPace): Record<string, number | boolean> {
  if (!pace) return {};
  if (pace.hold !== undefined) return { [`${side}Hold`]: pace.hold };

  return pace.speed === 1 ? {} : { [`${side}Speed`]: pace.speed, [`${side}SpeedReset`]: pace.resets };
}

/** Their server reads the word from the first question mark on. */
function nameOf({ name, titleSuffix, solo }: NewReaggieRoom): string {
  const shown = name.trim().slice(0, nameLimit).trim();

  return titleSuffix && !solo ? `${shown.replaceAll('?', '\uff1f')}${titleSuffix}` : shown;
}

/** Without a list of puzzles their server pairs the files, and takes only pairs of one size. */
function areEvenPairs(staged: readonly StagedReaggie[]): boolean {
  const sizes = staged.map(fileSizeOf);

  return (
    sizes.length % 2 === 0 &&
    sizes.every(({ width, height }, at) => {
      const front = sizes[at - (at % 2)];

      return width === front.width && height === front.height;
    })
  );
}

function addressOf(typed: string): string {
  return typed
    .trim()
    .replace(/[\s/?#\p{Cc}]+/gu, '-')
    .slice(0, addressLimit);
}

export function fieldsOf(
  room: NewReaggieRoom,
  puzzles: readonly LaidPuzzle[],
  staged: readonly StagedReaggie[],
  random: () => number = Math.random,
): Record<string, string> {
  const { cut } = room;
  const tags = room.tags.slice(0, tagLimit).map(tag => tag.slice(0, tagLengthLimit));
  const pieces = puzzles.reduce((sum, { places }) => sum + places.length, 0);
  const cells = puzzles.reduce((sum, { sites }) => sum + (sites?.length ?? 0), 0);
  const isLight = !room.solo && cells > mostShapedCells;
  const { loose, count } = puzzles.length === 1 ? looseGroupsOf(puzzles[0].bags) : { loose: [], count: 1 };
  const heldBack = Math.min(Math.floor(room.heldBack), count - 1, loose.length);
  const chosen = roomChoices.filter(
    choice =>
      choice !== 'hidePreview' &&
      choice !== 'voronoi' &&
      (choice !== 'flipping' || areEvenPairs(staged)) &&
      room.choices[choice] &&
      !neededBy(choice, room.choices),
  );

  return {
    name: nameOf(room),
    urlname: addressOf(room.address),
    size: staged
      .map(fileSizeOf)
      .map(({ width, height }) => `${width},${height}`)
      .join(';'),
    layouts: JSON.stringify(puzzles.map(puzzle => layoutOf(puzzle, isLight))),
    pieces: `${pieces}`,
    autism: '2',
    tabSize: `${cut.tabSize}`,
    jitter: `${cut.jitter}`,
    cornerJitter: `${cut.cornerJitter}`,
    tags: JSON.stringify(tags),
    ...Object.fromEntries(chosen.map(choice => [choice, 'yes'])),
    puzzles: JSON.stringify(specsOf(staged, room)),
    ...(room.solo && room.titleSuffix ? { rainbow: 'yes' } : {}),
    ...(heldBack ? { censor: JSON.stringify(shuffled(loose, random).slice(0, heldBack)) } : {}),
    ...(room.choices.hidePreview ? { preview: 'hide' } : {}),
    ...(cut.zigzag ? { zigzag: 'yes' } : {}),
    ...(cut.fakeEdgeChance > 0 ? { fakeEdge: 'yes' } : {}),
    ...(cut.noEdge ? { noedge: 'yes' } : {}),
    ...(room.choices.listable && room.key.trim() ? { key: room.key.trim().slice(0, keyLimit) } : {}),
  };
}
