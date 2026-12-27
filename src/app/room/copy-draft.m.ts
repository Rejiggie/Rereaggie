import { StagedPuzzle } from 'rejiggie-client/puzzle-picker/staged.m';
import { recordOf } from 'rejiggie-client/stored/json.m';
import { defaultCutSettings } from 'rejiggie-client/tabletop/cut/cut.m';
import { FilmPace, ownPace, paceOf } from '../film/film-time.m';
import {
  BackFit,
  FlippingRules,
  RoomChoice,
  StagedReaggie,
  nameLimit,
  newReaggieRoom,
  reachOf,
  tagLengthLimit,
  tagLimit,
} from '../making.m';
import { ReaggieSet } from '../transport/frames.s';
import type { ReaggieRoomFacts } from './room-store';

export interface RoomCopy {
  name: string;
  settings: Record<string, unknown>;
  films: Record<string, FilmPace>;
  staged: StagedReaggie[];
  grids: ({ rows: number; cols: number } | undefined)[];
}

interface KeptFacts {
  auth?: unknown;
  jukemusic?: unknown;
  jigchan?: unknown;
  votekick?: unknown;
  hidePreview?: unknown;
  nomultiselect?: unknown;
  nostack?: unknown;
  square?: unknown;
  ext?: Partial<Record<'selfdestruct' | 'ocensoredCount' | 'layouts', unknown>>;
}

const near = 0.001;

const fakeEdges = 0.25;

/** Quarter turns and the scale along the picture, read back from where their server says a face lies in its file. */
function faceOf(xf?: readonly number[]): { turns: number; scales: number[] } {
  if (!xf) return { turns: 0, scales: [1, 1] };

  const [a, b, , d, e] = xf;
  const turns = a > near ? 0 : b > near ? 1 : a < -near ? 2 : 3;

  return { turns, scales: [Math.abs(a) + Math.abs(b), Math.abs(d) + Math.abs(e)] };
}

const isScaled = ({ scales }: { scales: number[] }) => scales.some(scale => Math.abs(scale - 1) > near);

/** The pieces of several puzzles lie among each other only in a room that mixes them. */
function isMixed(layouts: unknown): boolean {
  const boxes = (Array.isArray(layouts) ? layouts : []).map(layout => {
    const places = recordOf(layout)['positions'] as [number, number][] | undefined;

    return places?.length ? [0, 1].map(axis => reachOf(places.map(place => place[axis]))) : undefined;
  });

  return boxes.some((one, at) =>
    boxes.slice(at + 1).some(other => {
      if (!one || !other) return false;

      const shared = [0, 1].map(
        axis => Math.min(one[axis][1], other[axis][1]) - Math.max(one[axis][0], other[axis][0]),
      );
      const smaller = [0, 1].map(axis =>
        Math.min(one[axis][1] - one[axis][0], other[axis][1] - other[axis][0]),
      );

      return shared.every((length, axis) => length > smaller[axis] / 2);
    }),
  );
}

const isSameShape = (one: number, other: number) => Math.abs(one / other - 1) <= 0.01;

export function draftOf(room: ReaggieRoomFacts, pictures: ReadonlyMap<string, StagedPuzzle>): RoomCopy {
  const kept = room as unknown as KeptFacts;
  const flipping = !!room.flipping;
  const sets = room.sets.filter(({ image, image2 }) =>
    [image, image2].every(one => !one || pictures.has(one)),
  );
  const inCells = sets.every(set => set.sites);
  const films: Record<string, FilmPace> = {};
  const { flips: usual, choices: usualChoices } = newReaggieRoom();

  const sideOf = (image: string, turns: number, pieceTarget: number): StagedReaggie => {
    const held = pictures.get(image)!;

    return {
      ...held,
      pieceTarget,
      pieceAspect: 1,
      ...(turns ? { turns } : {}),
      ...(turns % 2 ? { width: held.height, height: held.width } : {}),
    };
  };

  const film = ({ picture }: StagedReaggie, speed: unknown, resets: unknown, hold: unknown) => {
    const pace = paceOf(speed, resets, hold);

    if (JSON.stringify(pace) !== JSON.stringify(ownPace)) films[picture!] = pace;
  };

  const puzzles = sets.map((set: ReaggieSet & { pad?: unknown; pad2?: unknown }, at) => {
    const pieces = set.sites?.length ?? set.rows * set.cols;
    const backImage = flipping ? (set.image2 ?? (at < sets.length - 1 ? set.image : undefined)) : '';
    const behind = backImage ? Math.floor(pieces / 2) : 0;
    const faces = [faceOf(set.xf), faceOf(set.image2 ? set.xf2 : set.xf)];
    const front = sideOf(set.image, faces[0].turns, pieces - behind);
    const back = backImage ? sideOf(backImage, faces[1].turns, behind) : undefined;

    film(front, set.speed, set.speedReset, set.hold);
    if (back) film(back, set.speed2, set.speedReset2, set.hold2);

    const shape = set.width / set.height;
    const tookBackShape =
      !!back &&
      isSameShape(back.width / back.height, shape) &&
      !isSameShape(front.width / front.height, shape);
    const fitted: FlippingRules['fitted'] = set.pad || isScaled(faces[0]) || tookBackShape ? 'front' : 'back';
    const whole = back && fitted === 'front' ? back : front;
    const other = whole === front ? back : front;
    const face = faces[fitted === 'front' ? 0 : 1];
    const fit: BackFit =
      (fitted === 'front' ? set.pad : set.pad2) || face.scales.some(scale => scale > 1 + near)
        ? 'pad'
        : isScaled(face)
          ? 'crop'
          : other && !isSameShape(other.width / other.height, whole.width / whole.height)
            ? 'stretch'
            : 'pad';

    if (set.sites && !inCells) front.voronoi = true;

    const flips: FlippingRules = {
      ...usual,
      linked: !!set.linked,
      self: set.autoflip ? (set.autoflip.manual ? 'on' : 'only') : 'off',
      every: set.autoflip?.times.length ? set.autoflip.times : usual.every,
      fit,
      fitted,
    };

    return { front, back, flips };
  });

  const flips = (flipping && puzzles[0]?.flips) || usual;
  const isUsual = (own: FlippingRules) => JSON.stringify(own) === JSON.stringify(flips);
  const choices: Partial<Record<RoomChoice, boolean>> = {
    nsfw: !!room.nsfw,
    juke: !!room.juke,
    jukemusic: !!kept.jukemusic,
    jigchan: !!kept.jigchan,
    scores: !!(room.scores ?? usualChoices.scores),
    votekick: !!(kept.votekick ?? usualChoices.votekick),
    auth: !!kept.auth,
    sd: !!kept.ext?.selfdestruct,
    forceanon: !!room.anon,
    hidePreview: !!kept.hidePreview,
    nomultisel: !!kept.nomultiselect,
    nolock: !!room.nolockunlock,
    norect: !!room.norectselect,
    nostack: !!kept.nostack,
    rotation: !!room.rotation,
    flipping,
    mixsets: sets.length > 1 && isMixed(kept.ext?.layouts),
    sticky: !!room.ext?.sticky,
    rotting: !!room.ext?.rotting,
    square: !!kept.square,
    voronoi: inCells,
    listable: room.key === '',
  };
  return {
    name: room.name.slice(0, nameLimit),
    settings: {
      choices,
      cut: {
        tabSize: Number(room.tabSize ?? defaultCutSettings.tabSize),
        jitter: Number(room.jitter ?? defaultCutSettings.jitter),
        cornerJitter: Number(room.cornerJitter ?? defaultCutSettings.cornerJitter),
        zigzag: !!room.zigzag,
        fakeEdgeChance: room.fakeEdge ? fakeEdges : 0,
        noEdge: !!room.noedge,
      },
      flips,
      heldBack: Number(kept.ext?.ocensoredCount) || 0,
      tags: (room.tags ?? []).slice(0, tagLimit).map(tag => tag.slice(0, tagLengthLimit)),
    },
    films,
    staged: puzzles.flatMap(({ front, back, flips: own }) => [
      flipping && !isUsual(own) ? { ...front, flips: own } : front,
      ...(back ? [back] : []),
    ]),
    grids: sets.map(set => (set.sites ? undefined : { rows: set.rows, cols: set.cols })),
  };
}
