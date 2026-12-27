import { Point, Size } from 'rejiggie-client/shapes/plane.s';
import { BoardFun, FunKind } from 'rejiggie-client/board-fun/board-fun.s';
import { Facing, toBoardFrame, toTurn } from 'rejiggie-client/tabletop/piece/orientation.m';
import { ReaggieReplica, facingOfGroup } from '../../transport/replica.m';

type FigureKind = Exclude<FunKind, 'bugs'>;

export interface Funny extends Point {
  id: number;
  scale: number;
  gid?: number;
  pid?: number;
}

const sender = 4;

const licking = 0x8000;
const numbers = 0x7ffe;

const smallest = 0.25;
const largest = 0.5;

const mouths: Record<FigureKind, Point> = {
  chuu: { x: 412, y: 300 },
  lick: { x: -332.5, y: 113 },
};

const kindOf = (id: number): FigureKind => (id > licking ? 'lick' : 'chuu');

const clamped = (scale: number) => Math.min(largest, Math.max(smallest, scale || 0));

export function newFunnyId(kind: FigureKind, random: () => number = Math.random): number {
  return (kind === 'lick' ? licking : 0) + 1 + Math.floor(random() * numbers);
}

export function readFunny(view: DataView): Funny | undefined {
  if (view.byteLength < 19 || view.getUint8(1) !== sender) return undefined;

  const kind = view.getUint8(2);

  if (kind > 1 || (!kind && view.byteLength < 23)) return undefined;

  return {
    id: view.getInt32(3, true),
    x: view.getFloat32(7, true),
    y: view.getFloat32(11, true),
    scale: view.getFloat32(15, true),
    ...(kind ? {} : { gid: view.getUint16(19, true), pid: view.getUint16(21, true) }),
  };
}

export function toFun(replica: ReaggieReplica, funny: Funny): BoardFun | undefined {
  const { id, gid, pid } = funny;
  const kind = kindOf(id);
  const scale = clamped(funny.scale);
  const shown = { id, kind, scale: scale * unitOf(replica) };

  if (gid === undefined || pid === undefined) {
    const { x, y } = mouths[kind];

    return { ...shown, ...replica.toBoard(funny.x + x * scale, funny.y + y * scale) };
  }

  const group = replica.group(gid);
  const [pieceId] = group ? replica.pieceIdsOf({ ...group, indices: [pid] }) : [];
  const lies = pieceId === undefined ? undefined : lyingOf(replica, pieceId);

  if (!lies) return undefined;

  const step = twice(toBoardFrame, lies.facing, funny);
  const mouth = replica.toBoard(lies.spot.x + step.x, lies.spot.y + step.y);
  const own = turnedBack(lies.facing, mouth.x - lies.middle.x, mouth.y - lies.middle.y);

  return { ...shown, x: own.x + lies.size.width / 2, y: own.y + lies.size.height / 2, pieceId };
}

export function toFunny(
  replica: ReaggieReplica,
  fun: Omit<BoardFun, 'id' | 'age' | 'kind'> & { kind: FigureKind },
  id = newFunnyId(fun.kind),
): Funny | undefined {
  const scale = clamped(fun.scale / unitOf(replica));

  if (fun.pieceId === undefined) {
    const at = replica.toRoom(fun.x, fun.y);
    const { x, y } = mouths[fun.kind];

    return { id, x: at.x - x * scale, y: at.y - y * scale, scale };
  }

  const lies = lyingOf(replica, fun.pieceId);

  if (!lies) return undefined;

  const { facing, size, middle, spot } = lies;
  const step = toBoardFrame(facing, fun.x - size.width / 2, fun.y - size.height / 2);
  const mouth = replica.toRoom(middle.x + step.x, middle.y + step.y);

  return {
    id,
    ...twice(turnedBack, facing, { x: mouth.x - spot.x, y: mouth.y - spot.y }),
    scale,
    gid: lies.gid,
    pid: lies.pid,
  };
}

function lyingOf(
  replica: ReaggieReplica,
  pieceId: string,
): { gid: number; pid: number; facing: Facing; size: Size; middle: Point; spot: Point } | undefined {
  const group = replica.groupOf(pieceId);
  const size = replica.sizeOf(pieceId);

  if (!group || !size) return undefined;

  const pid = group.indices[replica.pieceIdsOf(group).indexOf(pieceId)];
  const placement = replica.placementsOf(group).find(placed => placed.pieceId === pieceId);

  if (pid === undefined || !placement) return undefined;

  return {
    gid: group.id,
    pid,
    facing: facingOfGroup(group),
    size,
    middle: { x: placement.x + size.width / 2, y: placement.y + size.height / 2 },
    spot: replica.spotFrom({ ...group, indices: [pid] }, placement),
  };
}

export function unitOf(replica: ReaggieReplica): number {
  return replica.toBoard(1, 0).x - replica.toBoard(0, 0).x;
}

/** Their page turns a held place with the piece twice before it draws it. */
function twice(turned: typeof toBoardFrame, facing: Facing, { x, y }: Point): Point {
  const once = turned(facing, x, y);

  return turned(facing, once.x, once.y);
}

function turnedBack({ turn, flipped }: Facing, x: number, y: number): Point {
  const upright = toBoardFrame({ turn: toTurn(4 - turn), flipped: false }, x, y);

  return { x: flipped ? -upright.x : upright.x, y: upright.y };
}
