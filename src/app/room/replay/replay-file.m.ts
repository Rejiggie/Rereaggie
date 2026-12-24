const fileMark = 'JG2\0';
const indexMark = 'JG2I';

const chunkHead = 20;
const indexEntry = 24;

const sinceLast = 2;

export interface ReplayRecord {
  at: number;
  message: string | ArrayBuffer;
}

export async function readReplay(file: ArrayBuffer): Promise<ReplayRecord[]> {
  const view = new DataView(file);

  if (!isMarked(view, 0, fileMark)) return readRecords(await unpack(new Uint8Array(file)), 0, false);

  const records: ReplayRecord[] = [];
  const end = endOfChunks(view);

  for (let at = fileMark.length; at + chunkHead <= end;) {
    const length = view.getUint32(at, true);
    const from = view.getUint32(at + 8, true);
    const flags = view.getUint32(at + 16, true);

    at += chunkHead;

    if (at + length > end) break;

    records.push(
      ...readRecords(await unpack(new Uint8Array(file, at, length)), from, (flags & sinceLast) !== 0),
    );
    at += length;
  }

  return records;
}

function isMarked(view: DataView, at: number, mark: string): boolean {
  return (
    at >= 0 &&
    at + mark.length <= view.byteLength &&
    [...mark].every((letter, index) => view.getUint8(at + index) === letter.charCodeAt(0))
  );
}

function endOfChunks(view: DataView): number {
  const end = view.byteLength;

  if (!isMarked(view, end - indexMark.length, indexMark)) return end;

  const index = view.getUint32(end - 8, true) * indexEntry + 8;

  return index <= end - fileMark.length ? end - index : end;
}

async function unpack(bytes: Uint8Array<ArrayBuffer>): Promise<ArrayBuffer> {
  return new Response(
    new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate')),
  ).arrayBuffer();
}

function readRecords(bytes: ArrayBuffer, from: number, isSince: boolean): ReplayRecord[] {
  const records: ReplayRecord[] = [];
  const view = new DataView(bytes);
  let offset = 0;
  let time = from;

  const number = (): number => {
    for (let value = 0, unit = 1; offset < view.byteLength; unit *= 128) {
      const byte = view.getUint8(offset++);

      value += (byte & 127) * unit;

      if (byte < 128) return value;
    }

    return NaN;
  };

  while (offset < view.byteLength) {
    const at = number();
    let length = number();
    const isText = length === 0;

    if (isText) length = number();

    if (!(offset + length <= view.byteLength)) break;

    const message = bytes.slice(offset, offset + length);

    offset += length;
    time = isSince ? time + at : at;
    records.push({ at: time, message: isText ? new TextDecoder().decode(message) : message });
  }

  return records;
}
