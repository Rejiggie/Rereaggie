import { Size } from 'rejiggie-client/shapes/plane.s';
import { SoloListing } from 'rejiggie-client/solo/solo.s';
import { toTurn } from 'rejiggie-client/tabletop/piece/orientation.m';
import type { ReaggieRoomFacts } from '../room/room-store';
import { FaceTransform } from '../cut/face.m';
import { ReaggieGroup, ReaggiePlacement, ReaggieSet } from '../transport/frames.s';
import { BackFit, ReaggieBag, SelfFlipping, StartFace, reachOf, shuffled } from '../making.m';
import { SoloBag, SoloRoom } from './solo.s';

export { isSolo } from 'rejiggie-client/solo/solo.m';

export const soloElsewhere = 'open elsewhere';
export const soloUnread = 'unread';

export const outOfSight = 0xdeadbabe;

const shortestSide = 1500;
const padding = 500;

interface Layout {
  bags: ReaggieBag[];
  positions: [number, number][];
  setConfig?: { cols: number; rows: number };
  voronoiConfig?: { sites: [number, number][]; neighbors: number[][] };
}

interface Spec {
  front: number;
  frontRot: number;
  frontSpeed?: number;
  frontSpeedReset?: boolean;
  frontHold?: number;
  back?: number;
  backRot?: number;
  backSpeed?: number;
  backSpeedReset?: boolean;
  backHold?: number;
  fit: BackFit;
  fitted: 'back' | 'front';
  startFace?: StartFace;
  linked?: boolean;
  autoflip?: SelfFlipping;
  autoflipTimes?: number[];
}

const turnedSize = ([width, height]: number[], turns = 0): Size =>
  turns % 2 ? { width: height, height: width } : { width, height };

function faceOf(file: Size, turns: number, whole: Size, fit?: BackFit): FaceTransform {
  let [w, h] = [1, 1];

  if (fit && fit !== 'stretch') {
    const ratios = [whole.width / file.width, whole.height / file.height];
    const scale = fit === 'pad' ? Math.min(...ratios) : Math.max(...ratios);

    w = (file.width * scale) / whole.width;
    h = (file.height * scale) / whole.height;
  }

  const across = [1 / w, 0, (w - 1) / 2 / w];
  const down = [0, 1 / h, (h - 1) / 2 / h];
  const back = ([a, b, c]: number[]) => [-a, -b, 1 - c];
  const [x, y] = [
    [across, down],
    [down, back(across)],
    [back(across), back(down)],
    [back(down), across],
  ][turns % 4];

  return [...x, ...y] as unknown as FaceTransform;
}

function setsOf(layouts: readonly Layout[], specs: readonly Spec[], sizes: number[][], names: string[]) {
  const shapes = specs.map(spec => {
    const front = turnedSize(sizes[spec.front], spec.frontRot);
    const back = spec.back === undefined ? undefined : turnedSize(sizes[spec.back], spec.backRot);

    return { front, back, whole: back && spec.fitted === 'front' ? back : front };
  });
  const onBoard = shapes.map(({ whole: { width, height } }) => {
    const scale = Math.max(1, shortestSide / width, shortestSide / height);

    return { width: width * scale, height: height * scale };
  });
  const area = Math.max(...onBoard.map(({ width, height }) => width * height));

  return specs.map((spec, at): ReaggieSet => {
    const { front, back, whole } = shapes[at];
    const { width, height } = onBoard[at];
    const scale = Math.sqrt(area / (width * height));
    const { setConfig, voronoiConfig } = layouts[at];

    return {
      image: names[spec.front],
      width: width * scale,
      height: height * scale,
      imageWidth: whole.width,
      imageHeight: whole.height,
      cols: setConfig?.cols ?? 1,
      rows: setConfig?.rows ?? 1,
      ...(voronoiConfig ? { sites: voronoiConfig.sites } : {}),
      xf: [...faceOf(front, spec.frontRot, whole, whole === front ? undefined : spec.fit)],
      speed: spec.frontSpeed,
      speedReset: spec.frontSpeedReset,
      hold: spec.frontHold,
      ...(back
        ? {
            image2: names[spec.back!],
            xf2: [...faceOf(back, spec.backRot ?? 0, whole, whole === back ? undefined : spec.fit)],
            speed2: spec.backSpeed,
            speedReset2: spec.backSpeedReset,
            hold2: spec.backHold,
            linked: !!spec.linked,
            ...(spec.autoflip && spec.autoflipTimes?.length
              ? { autoflip: { times: spec.autoflipTimes, manual: spec.autoflip === 'on' } }
              : {}),
          }
        : {}),
    };
  });
}

function groupsIn(
  { bags, positions }: Layout,
  set: number,
  first: number,
  turnFor: (joined: boolean) => Pick<ReaggieGroup, 'rot' | 'f'>,
): { group: ReaggieGroup; bag: ReaggieBag }[] {
  return bags.flatMap(bag => {
    const lumps = bag.presolved ? [bag.pieces] : bag.pieces.map(piece => [piece]);

    return lumps
      .filter(indices => indices.length)
      .map(indices => {
        const [left, right] = reachOf(indices.map(index => positions[index][0]));
        const [top, bottom] = reachOf(indices.map(index => positions[index][1]));

        return {
          bag,
          group: {
            id: first + indices[0],
            ids: indices.slice(1).map(index => first + index),
            indices: [...indices],
            set,
            x: (left + right) / 2,
            y: (top + bottom) / 2,
            ...turnFor(indices.length > 1),
          },
        };
      });
  });
}

export function sizeOf({ indices, rot = 0 }: ReaggieGroup, set: ReaggieSet): Size {
  if (set.sites) {
    const side = Math.sqrt((set.width * set.height) / set.sites.length) * 2;

    const [left, right] = reachOf(indices.map(index => (set.sites![index][0] * set.width) / set.imageWidth));
    const [top, bottom] = reachOf(
      indices.map(index => (set.sites![index][1] * set.height) / set.imageHeight),
    );

    return turnedSize([right - left + side, bottom - top + side], rot);
  }

  const [left, right] = reachOf(indices.map(index => index % set.cols));
  const [top, bottom] = reachOf(indices.map(index => Math.floor(index / set.cols)));

  return turnedSize(
    [((right - left + 1) * set.width) / set.cols, ((bottom - top + 1) * set.height) / set.rows],
    rot,
  );
}

const placeOf = ({ id, x, y }: ReaggieGroup): ReaggiePlacement => ({ id, x, y });

export function soloRoomOf(
  fields: Readonly<Record<string, string>>,
  { id, madeAt, pictures }: Pick<SoloRoom, 'id' | 'madeAt' | 'pictures'>,
  random: () => number = Math.random,
): SoloRoom {
  const isOn = (field: string) => fields[field] === 'yes';
  const layouts = JSON.parse(fields['layouts']) as Layout[];
  const specs = JSON.parse(fields['puzzles']) as Spec[];
  const sizes = fields['size'].split(';').map(size => size.split(',').map(Number));
  const sets = setsOf(layouts, specs, sizes, [...pictures]);
  const bags: SoloBag[] = [];
  const groups: ReaggieGroup[] = [];
  let first = 0;

  layouts.forEach((layout, at) => {
    const { startFace, back } = specs[at];
    const from = first;
    const laid = groupsIn(layout, at, from, joined => {
      const rot = isOn('rotation') && !joined ? Math.floor(random() * 4) : 0;
      const f =
        back !== undefined &&
        (startFace === 'back' || (startFace === 'random' && !joined && random() >= 0.5));

      return { rot: f ? toTurn(-rot) : rot, f };
    });

    first += layout.positions.length;
    groups.push(...laid.map(({ group }) => group));

    for (const bag of layout.bags) {
      const until = layout.bags.find(other => other.id === bag.hiddenUntil);

      if (until)
        bags.push({
          until: until.pieces.map(piece => from + piece),
          places: laid.filter(({ bag: own }) => own === bag).map(({ group }) => group),
        });
    }
  });

  const board = fit(groups, sets);
  const censored = new Set(fields['censor'] ? (JSON.parse(fields['censor']) as number[]) : []);
  const heldBack = groups.filter((_, at) => censored.has(at)).map(placeOf);
  const placed = bags.map(({ until, places }) => ({
    until,
    places: (places as ReaggieGroup[]).map(placeOf),
  }));

  const unseen = new Set([...heldBack, ...placed.flatMap(({ places }) => places)].map(({ id }) => id));

  for (const group of groups) if (unseen.has(group.id)) group.x = group.y = outOfSight;

  return {
    id,
    madeAt,
    pictures,
    bags: placed,
    heldBack,
    ...(heldBack.length && layouts[0].voronoiConfig ? { neighbors: layouts[0].voronoiConfig.neighbors } : {}),
    facts: {
      ...board,
      name: fields['name'],
      seed: Math.floor(random() * 65536),
      jitter: fields['jitter'],
      tabSize: fields['tabSize'],
      cornerJitter: fields['cornerJitter'],
      fakeEdge: isOn('fakeEdge'),
      zigzag: isOn('zigzag'),
      noedge: isOn('noedge'),
      square: isOn('square'),
      rotation: isOn('rotation'),
      flipping: specs.some(({ back }) => back !== undefined),
      hidePreview: fields['preview'] === 'hide',
      nolockunlock: isOn('nolock'),
      nomultiselect: isOn('nomultisel'),
      norectselect: isOn('norect'),
      nostack: isOn('nostack'),
      sets,
      groups: shuffled(groups, random),
      ext: {
        rotting: isOn('rotting'),
        sticky: isOn('sticky'),
        ...(isOn('rainbow') ? { gay: true } : {}),
        ...(heldBack.length ? { ocensoredCount: heldBack.length } : {}),
        ...(layouts.length > 1 ? { layouts: layouts.map(cornersOf) } : {}),
      },
    } as ReaggieRoomFacts,
  };
}

function cornersOf({ positions }: Layout) {
  const [left, right] = reachOf(positions.map(([x]) => x));
  const [top, bottom] = reachOf(positions.map(([, y]) => y));

  return {
    positions: [
      [left, top],
      [right, bottom],
    ],
  };
}

function fit(groups: readonly ReaggieGroup[], sets: readonly ReaggieSet[]) {
  const sizes = groups.map(group => sizeOf(group, sets[group.set]));
  const [left] = reachOf(groups.map(({ x }, at) => x - sizes[at].width / 2));
  const [, right] = reachOf(groups.map(({ x }, at) => x + sizes[at].width / 2));
  const [top] = reachOf(groups.map(({ y }, at) => y - sizes[at].height / 2));
  const [, bottom] = reachOf(groups.map(({ y }, at) => y + sizes[at].height / 2));

  for (const group of groups) {
    group.x += padding - left;
    group.y += padding - top;
  }

  return { boardWidth: right - left + 2 * padding, boardHeight: bottom - top + 2 * padding };
}

export function countIn({ sites, cols, rows }: ReaggieSet): number {
  return sites?.length ?? cols * rows;
}

export function listingOf({ id, madeAt, facts: { name, sets, groups, ext } }: SoloRoom): SoloListing {
  const pieces = sets.reduce((sum, set) => sum + countIn(set), 0);
  const joins = Math.max(1, pieces - sets.length);

  return {
    id,
    madeAt,
    name,
    hasRainbowTitle: !!ext?.gay,
    pieces,
    percent: Math.floor(((pieces - groups.length) / joins) * 100),
  };
}
