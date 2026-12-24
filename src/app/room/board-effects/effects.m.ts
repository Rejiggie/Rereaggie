const senders = { bugs: 1, text: 2 } as const;

export interface RunningText {
  text: string;

  top: number;
  size: number;
}

export interface Swarm {
  x: number;
  y: number;
  seed: number;
}

export function effectOf(view: DataView): { text: RunningText } | { swarm: Swarm } | undefined {
  if (view.byteLength < 4 || view.getUint8(2) !== 0) return undefined;

  if (view.getUint8(1) === senders.bugs && view.byteLength >= 15)
    return {
      swarm: { x: view.getFloat32(3, true), y: view.getFloat32(7, true), seed: view.getInt32(11, true) },
    };

  if (view.getUint8(1) !== senders.text) return undefined;

  let end = 3;

  while (end < view.byteLength && view.getUint8(end)) end++;

  if (view.byteLength < end + 9) return undefined;

  return {
    text: {
      text: new TextDecoder().decode(new Uint8Array(view.buffer, view.byteOffset + 3, end - 3)),
      top: view.getFloat32(end + 1, true),
      size: view.getFloat32(end + 5, true),
    },
  };
}
