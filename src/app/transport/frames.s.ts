export interface ReaggieSet {
  image: string;
  image2?: string;
  width: number;
  height: number;
  imageWidth: number;
  imageHeight: number;
  cols: number;
  rows: number;
  pieceWidth?: number;
  pieceHeight?: number;
  seed?: number | null;
  count?: number;
  sites?: [number, number][];

  xf?: number[];
  xf2?: number[];

  speed?: number;
  speedReset?: boolean;
  hold?: number;

  speed2?: number;
  speedReset2?: boolean;
  hold2?: number;

  linked?: boolean;

  autoflip?: { times: number[]; manual: boolean };
}

export interface ReaggieGroup {
  id: number;
  ids: number[];
  indices: number[];
  set: number;
  x: number;
  y: number;
  rot?: number;
  f?: boolean;
  locked?: boolean;

  selected?: number | false;

  dragged?: number | false;

  /** When it began to rot, by the server's clock. */
  rotp?: number;
}

export interface ReaggieRoom {
  name: string;
  seed: number;
  boardWidth: number;
  boardHeight: number;

  jitter: unknown;
  tabSize: unknown;
  cornerJitter: unknown;
  fakeEdge?: boolean;
  zigzag?: boolean;
  noedge?: boolean;
  rotation?: boolean;
  flipping?: boolean;
  sets: ReaggieSet[];
  groups: ReaggieGroup[];

  nolockunlock?: boolean;

  norectselect?: boolean;

  ext?: { rotting?: unknown; sticky?: unknown; gay?: unknown };

  anon?: boolean;
}

export interface ReaggieUser {
  id: number;
  name: string;
  color: string;

  isHost?: string[] | number;

  hasToken?: boolean;

  avatar?: string;
  banner?: string;
}

export interface ReaggiePlacement {
  id: number;
  x: number;
  y: number;
}

export interface ReaggieTurn {
  id: number;

  rot: number;
}

export interface ReaggieFlip extends ReaggiePlacement {
  f: boolean;

  /** Turned over as one block with the others that say so. */
  asOne?: boolean;
}

export interface ReaggieMerge {
  kept: number;
  merged: number;
  x: number;
  y: number;
}

export interface ReaggieMessage {
  type: string;
  text?: Record<string, unknown>;
  opcode?: number;
  view?: DataView;
}
