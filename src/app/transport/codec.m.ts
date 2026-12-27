import { ReaggieJoin, ReaggieText } from './family.s';
import {
  ReaggieFlip,
  ReaggieGroup,
  ReaggieMerge,
  ReaggieMessage,
  ReaggiePlacement,
  ReaggieRoom,
  ReaggieTurn,
} from './frames.s';

export const Opcode = {
  Pick: 0x01,
  Move: 0x02,
  Drop: 0x03,
  Select: 0x04,
  Deselect: 0x05,
  Merge: 0x06,
  Rotate: 0x07,
  Lock: 0x08,
  Unlock: 0x09,
  ForceRelease: 0x0a,
  Heartbeat: 0x0b,
  Flip: 0x0f,
  Rot: 0x61,
  SetCommitted: 0x62,
  UnsetCommitted: 0x63,
  RoomSync: 0x70,
  Revert: 0xbb,
  NewSet: 0xfe,
} as const;

export type PlacingOpcode = typeof Opcode.Pick | typeof Opcode.Move | typeof Opcode.Drop;

export type NamingOpcode =
  | typeof Opcode.Select
  | typeof Opcode.Deselect
  | typeof Opcode.Lock
  | typeof Opcode.Unlock
  | typeof Opcode.ForceRelease;

export function readMessage(data: string | ArrayBuffer): ReaggieMessage {
  if (typeof data !== 'string') {
    const view = new DataView(data);

    return view.byteLength
      ? { type: hex(view.getUint8(0)), opcode: view.getUint8(0), view }
      : { type: 'empty' };
  }

  try {
    const text = JSON.parse(data) as ReaggieText | null;

    return text && typeof text === 'object' ? { type: String(text['type']), text } : { type: 'text' };
  } catch {
    return { type: 'text' };
  }
}

function hex(opcode: number): string {
  return `0x${opcode.toString(16).padStart(2, '0')}`;
}

export function senderOf(view: DataView): number {
  return view.byteLength >= 3 ? view.getUint16(1, true) : 0;
}

export function readPlacements(view: DataView): ReaggiePlacement[] {
  const placements: ReaggiePlacement[] = [];

  for (let at = 3; at + 10 <= view.byteLength; at += 10)
    placements.push({
      id: view.getUint16(at, true),
      x: view.getFloat32(at + 2, true),
      y: view.getFloat32(at + 6, true),
    });

  return placements;
}

export function readGroupIds(view: DataView): number[] {
  const ids: number[] = [];

  for (let at = 3; at + 2 <= view.byteLength; at += 2) ids.push(view.getUint16(at, true));

  return ids;
}

export function readMerge(view: DataView): ReaggieMerge | undefined {
  if (view.byteLength < 15) return undefined;

  return {
    kept: view.getUint16(3, true),
    merged: view.getUint16(5, true),
    x: view.getFloat32(7, true),
    y: view.getFloat32(11, true),
  };
}

export function readTurns(view: DataView): ReaggieTurn[] {
  const turns: ReaggieTurn[] = [];

  for (let at = 3; at + 3 <= view.byteLength; at += 3)
    turns.push({ id: view.getUint16(at, true), rot: view.getUint8(at + 2) & 3 });

  return turns;
}

export function readRots(view: DataView): Pick<ReaggieGroup, 'id' | 'rotp'>[] {
  const rots: Pick<ReaggieGroup, 'id' | 'rotp'>[] = [];

  for (let at = 1; at + 10 <= view.byteLength; at += 10)
    rots.push({ id: view.getUint16(at, true), rotp: view.getFloat64(at + 2, true) });

  return rots;
}

const faceDown = 1;
const oneOfBlock = 4;

export function readFlips(view: DataView): ReaggieFlip[] {
  const flips: ReaggieFlip[] = [];

  for (let at = 3; at + 11 <= view.byteLength; at += 11)
    flips.push({
      id: view.getUint16(at, true),
      f: (view.getUint8(at + 2) & faceDown) !== 0,
      x: view.getFloat32(at + 3, true),
      y: view.getFloat32(at + 7, true),
      ...(view.getUint8(at + 2) & oneOfBlock ? { asOne: true } : {}),
    });

  return flips;
}

export function readGroups(view: DataView, from: number, rotting: boolean): ReaggieGroup[] {
  let at = from;
  const groups: ReaggieGroup[] = [];

  const count = view.getUint16(at, true);

  at += 2;

  const numbers = (many: number): number[] =>
    Array.from({ length: many }, () => {
      at += 2;

      return view.getUint16(at - 2, true);
    });

  for (let index = 0; index < count; index++) {
    const status = view.getUint16(at + 2, true);
    const idCount = view.getUint16(at + 12, true);
    const indexCount = view.getUint16(at + 14, true);
    const group: ReaggieGroup = {
      id: view.getUint16(at, true),
      x: view.getFloat32(at + 4, true),
      y: view.getFloat32(at + 8, true),
      set: status >> 8,
      rot: status & 3,
      locked: (status & 4) !== 0,
      f: (status & 8) !== 0,
      ids: [],
      indices: [],
    };

    const rotp = rotting ? view.getFloat64(at + 16, true) : NaN;

    if (rotp > 0) group.rotp = rotp;

    at += rotting ? 24 : 16;

    if (status & 16) [group.selected] = numbers(1);

    group.ids = numbers(idCount);
    group.indices = numbers(indexCount);
    groups.push(group);
  }

  return groups;
}

export function readRoomSync(view: DataView): ReaggieRoom | undefined {
  try {
    const length = view.getUint32(1, true);
    const text = new TextDecoder().decode(new Uint8Array(view.buffer, view.byteOffset + 5, length));
    const room = JSON.parse(text) as ReaggieRoom;

    return { ...room, groups: readGroups(view, 5 + length, !!room.ext?.rotting) };
  } catch {
    return undefined;
  }
}

function frameOf(opcode: number, user: number, count: number, size: number): DataView {
  const view = new DataView(new ArrayBuffer(3 + count * size));

  view.setUint8(0, opcode);
  view.setUint16(1, user, true);

  return view;
}

export function encodePlacements(
  opcode: PlacingOpcode,
  user: number,
  placements: readonly ReaggiePlacement[],
): ArrayBuffer {
  const view = frameOf(opcode, user, placements.length, 10);

  placements.forEach(({ id, x, y }, index) => {
    view.setUint16(3 + index * 10, id, true);
    view.setFloat32(5 + index * 10, x, true);
    view.setFloat32(9 + index * 10, y, true);
  });

  return view.buffer as ArrayBuffer;
}

export function encodeGroupIds(opcode: NamingOpcode, user: number, ids: readonly number[]): ArrayBuffer {
  const view = frameOf(opcode, user, ids.length, 2);

  ids.forEach((id, index) => view.setUint16(3 + index * 2, id, true));

  return view.buffer as ArrayBuffer;
}

export function encodeMerge(user: number, merge: ReaggieMerge): ArrayBuffer {
  const view = frameOf(Opcode.Merge, user, 1, 12);

  view.setUint16(3, merge.kept, true);
  view.setUint16(5, merge.merged, true);
  view.setFloat32(7, merge.x, true);
  view.setFloat32(11, merge.y, true);

  return view.buffer as ArrayBuffer;
}

export function encodeTurns(user: number, turns: readonly ReaggieTurn[]): ArrayBuffer {
  const view = frameOf(Opcode.Rotate, user, turns.length, 3);

  turns.forEach(({ id, rot }, index) => {
    view.setUint16(3 + index * 3, id, true);
    view.setUint8(5 + index * 3, rot);
  });

  return view.buffer as ArrayBuffer;
}

export function encodeFlips(
  user: number,
  flips: readonly (Pick<ReaggieFlip, 'id' | 'f'> & Partial<ReaggieFlip>)[],
): ArrayBuffer {
  const view = frameOf(Opcode.Flip, user, flips.length, 11);

  flips.forEach(({ id, f, x = 0, y = 0, asOne }, index) => {
    view.setUint16(3 + index * 11, id, true);
    view.setUint8(5 + index * 11, (f ? faceDown : 0) | (asOne ? oneOfBlock : 0));
    view.setFloat32(6 + index * 11, x, true);
    view.setFloat32(10 + index * 11, y, true);
  });

  return view.buffer as ArrayBuffer;
}

export function encodeRots(groups: readonly ReaggieGroup[]): ArrayBuffer {
  const view = new DataView(new ArrayBuffer(1 + groups.length * 10));

  view.setUint8(0, Opcode.Rot);

  groups.forEach(({ id, rotp = NaN }, index) => {
    view.setUint16(1 + index * 10, id, true);
    view.setFloat64(3 + index * 10, rotp, true);
  });

  return view.buffer;
}

export function encodeJoin(room: string, join: ReaggieJoin): string {
  return JSON.stringify({ type: 'user', room, ...join });
}

export function encodeHeartbeat(id: number, now: number): ArrayBuffer {
  const view = new DataView(new ArrayBuffer(11));

  view.setUint8(0, Opcode.Heartbeat);
  view.setUint16(1, id, true);
  view.setFloat64(3, now, true);

  return view.buffer;
}
