import { HelperDirection, HelperMood, HelperState } from 'rejiggie-client/shapes/hub.s';

export const mascotOpcode = {
  told: 0xaa,
  pick: 0xab,
  move: 0xac,
  drop: 0xad,
  pat: 0xae,
  unpat: 0xaf,
} as const;

const mascotManager = 0;

const moods: Partial<Record<string, HelperMood>> = {
  idle: 'idle',
  run: 'run',
  push: 'push',
  break: 'break',
  win: 'win',
  eat: 'eat',
  fall: 'fall',
  landing: 'land',
  patting: 'pat',
  picked: 'held',
  ntr: 'love',
  bow: 'bow',
};

const directions: readonly HelperDirection[] = ['up', 'down', 'left', 'right'];

export type MascotNews =
  | { kind: 'called'; id: number; costume: number }
  | { kind: 'gone'; id: number }
  | { kind: 'mood'; id: number; mood: HelperMood; dir: HelperDirection }
  | { kind: 'at'; id: number; x: number; y: number; mood?: HelperMood }
  | { kind: 'mine'; id: number };

/** The numbers of `costumeLayers` in rejiggie-client. */
const look = { rudolph: 18, crossed: 23, ribbonEars: 41, bare: 43 } as const;

const jigHairs = [1, 0, 2, 4, 3];
const gieHairs = [2, 0, 3, 1];

export function costumeOf(variant: number): number {
  const perUniform = 18;
  const ordinary = 4 * perUniform;

  if (variant >= ordinary && variant < ordinary + 5) return look.rudolph + variant - ordinary;
  if (variant < 0 || variant >= ordinary) return look.bare;

  const uniform = Math.floor(variant / perUniform);
  const hair = Math.floor((variant % perUniform) / 2);
  const ears = variant % 2 === 1;
  const summer = uniform < 2 ? 1 : 0;
  const isGie = hair >= jigHairs.length;
  const own = isGie ? 10 + gieHairs[hair - jigHairs.length] * 2 + summer : jigHairs[hair] * 2 + summer;

  if (isGie !== (uniform % 2 === 1)) return look.crossed + own + (ears ? 0 : look.bare);
  if (ears && !isGie && jigHairs[hair] === 4) return look.ribbonEars + summer;

  return own + (ears ? 0 : look.bare);
}

export function readMascot(view: DataView): MascotNews | undefined {
  if (view.byteLength < 5 || view.getUint8(1) !== mascotManager) return undefined;

  const action = view.getUint8(2);
  const id = view.getInt16(3, true);

  switch (action) {
    case 0:
      return { kind: 'called', id, costume: costumeOf(view.byteLength >= 9 ? view.getUint32(5, true) : 5) };
    case 1:
      return { kind: 'gone', id };
    case 2: {
      let end = 5;

      while (end < view.byteLength && view.getUint8(end)) end++;

      const name = String.fromCharCode(...new Uint8Array(view.buffer, view.byteOffset + 5, end - 5));
      const dir = end + 1 < view.byteLength ? view.getUint8(end + 1) : 1;

      return { kind: 'mood', id, mood: moods[name] ?? 'idle', dir: directions[dir] ?? 'down' };
    }
    case 4:
      return { kind: 'mine', id };
    case 5:
      return { kind: 'mood', id, mood: 'pat', dir: 'down' };
    case 6:
      return { kind: 'mood', id, mood: 'idle', dir: 'down' };
    case 3:
    case mascotOpcode.pick:
    case mascotOpcode.drop: {
      if (view.byteLength < 13) return undefined;

      const mood = action === 3 ? undefined : action === mascotOpcode.pick ? 'held' : 'idle';

      return { kind: 'at', id, x: view.getFloat32(5, true), y: view.getFloat32(9, true), mood };
    }
    default:
      return undefined;
  }
}

export function encodeMascotAt(opcode: 0xab | 0xac | 0xad, id: number, x: number, y: number): ArrayBuffer {
  const view = new DataView(new ArrayBuffer(11));

  view.setUint8(0, opcode);
  view.setUint16(1, id, true);
  view.setFloat32(3, x, true);
  view.setFloat32(7, y, true);

  return view.buffer;
}

export function encodeMascotPat(id: number, patting: boolean): ArrayBuffer {
  const view = new DataView(new ArrayBuffer(3));

  view.setUint8(0, patting ? mascotOpcode.pat : mascotOpcode.unpat);
  view.setUint16(1, id, true);

  return view.buffer;
}

export function newMascot(id: number, costume: number): HelperState {
  return {
    id,
    owner: '',
    costume,
    x: 0,
    y: 0,
    state: 'idle',
    dir: 'down',
    food: 0,
    heldBy: null,
    patters: [],
    lover: null,
    piece: null,
  };
}
