import { Opcode } from '../transport/codec.m';
import { ReaggieGroup } from '../transport/frames.s';
import { ReaggieReplica, isHidden } from '../transport/replica.m';

const mostMoments = 40;

export interface PastBoard {
  at: number;
  message: ArrayBuffer;
}

export function encodeRevert(groups: readonly ReaggieGroup[], rotting: boolean): ArrayBuffer {
  const fixed = rotting ? 24 : 16;
  const size = groups.reduce((sum, { ids, indices }) => sum + fixed + 2 * (ids.length + indices.length), 3);
  const view = new DataView(new ArrayBuffer(size));

  let at = 3;

  view.setUint8(0, Opcode.Revert);
  view.setUint16(1, groups.length, true);

  for (const group of groups) {
    const { ids, indices } = group;
    const status = (group.rot ?? 0) | (group.locked ? 4 : 0) | (group.f ? 8 : 0) | (group.set << 8);

    view.setUint16(at, group.id, true);
    view.setUint16(at + 2, status, true);
    view.setFloat32(at + 4, group.x, true);
    view.setFloat32(at + 8, group.y, true);
    view.setUint16(at + 12, ids.length, true);
    view.setUint16(at + 14, indices.length, true);

    if (rotting) view.setFloat64(at + 16, NaN, true);

    at += fixed;

    for (const number of [...ids, ...indices]) {
      view.setUint16(at, number, true);
      at += 2;
    }
  }

  return view.buffer as ArrayBuffer;
}

/** What was held back then and is out by now stays where it lies: a room brings such pieces out only once. */
export function withShownKept(groups: readonly ReaggieGroup[], now: ReaggieReplica): ReaggieGroup[] {
  return groups.map(group => {
    const [first] = group.indices;
    const lying = isHidden(group) ? now.groupAt(group.set, first) : undefined;

    if (!lying || isHidden(lying)) return group;

    return { ...group, ...now.spotFrom(group, now.placementsOf(lying)[lying.indices.indexOf(first)]) };
  });
}

export function withMoment(past: readonly PastBoard[], now: PastBoard): readonly PastBoard[] {
  const last = past.at(-1);

  if (last && sameBytes(last.message, now.message)) return past;

  const kept = past.length < mostMoments ? past : past.filter((_, index) => index === 0 || index % 2 === 1);

  return [...kept, now];
}

function sameBytes(one: ArrayBuffer, other: ArrayBuffer): boolean {
  if (one.byteLength !== other.byteLength) return false;

  const others = new Uint8Array(other);

  return new Uint8Array(one).every((byte, index) => byte === others[index]);
}
