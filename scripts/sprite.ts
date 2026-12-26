import { crc32, deflateSync, inflateSync } from 'node:zlib';

export interface Layer {
  name: string;
  cels: number[];
}

export interface Tag {
  name: string;
  from: number;
  to: number;
  direction: string;
}

export interface Sprite {
  canvas: [width: number, height: number];
  frames: number[];
  layers: Layer[];
  tags: Tag[];
}

const chunkTypes = { layer: 0x2004, cel: 0x2005, tags: 0x2018 };
const directions = ['forward', 'reverse', 'pingpong', 'pingpong_reverse'];
const bytesPerCel = 12;

export function readSprite(bytes: Buffer, onCel?: (cel: Buffer, frame: number) => void): Sprite {
  const sprite: Sprite = {
    canvas: [bytes.readUInt16LE(8), bytes.readUInt16LE(10)],
    frames: [],
    layers: [],
    tags: [],
  };
  const frameCount = bytes.readUInt16LE(6);
  let at = 128;

  for (let frame = 0; frame < frameCount; frame++) {
    const end = at + bytes.readUInt32LE(at);
    const chunks = bytes.readUInt32LE(at + 12) || bytes.readUInt16LE(at + 6);
    let chunk = at + 16;

    sprite.frames.push(bytes.readUInt16LE(at + 8));

    for (let turn = 0; turn < chunks; turn++) {
      readChunk(bytes, chunk, frame, sprite);
      if (bytes.readUInt16LE(chunk + 4) === chunkTypes.cel)
        onCel?.(bytes.subarray(chunk + 6, chunk + bytes.readUInt32LE(chunk)), frame);
      chunk += bytes.readUInt32LE(chunk);
    }

    at = end;
  }

  return sprite;
}

function readChunk(bytes: Buffer, chunk: number, frame: number, { layers, tags }: Sprite) {
  const type = bytes.readUInt16LE(chunk + 4);
  const data = chunk + 6;

  if (type === chunkTypes.layer) layers.push({ name: textAt(bytes, data + 16), cels: [] });
  if (type === chunkTypes.cel) {
    const cels = layers[bytes.readUInt16LE(data)]?.cels;

    if (cels && !cels.includes(frame)) cels.push(frame);
  }

  if (type !== chunkTypes.tags) return;

  let tag = data + 10;

  for (let left = bytes.readUInt16LE(data); left > 0; left--) {
    tags.push({
      name: textAt(bytes, tag + 17),
      from: bytes.readUInt16LE(tag),
      to: bytes.readUInt16LE(tag + 2),
      direction: directions[bytes.readUInt8(tag + 4)] ?? 'forward',
    });
    tag += 19 + bytes.readUInt16LE(tag + 17);
  }
}

function textAt(bytes: Buffer, at: number): string {
  return bytes.toString('utf8', at + 2, at + 2 + bytes.readUInt16LE(at));
}

/** The sheet's records stand in the order of the layers, one for each frame a layer has a picture in. */
export function sheetOf(sprite: Sprite, records: Buffer): Sprite {
  const cels = sprite.layers.reduce((sum, layer) => sum + layer.cels.length, 0);

  if (cels * bytesPerCel !== records.length)
    throw new Error(`${cels} pictures in the drawing and ${records.length / bytesPerCel} in the sheet`);

  return { ...sprite, layers: sprite.layers.filter(layer => layer.cels.length) };
}

export function stripOf(bytes: Buffer) {
  const cels: [cel: Buffer, frame: number][] = [];
  const sprite = readSprite(bytes, (cel, frame) => cels.push([cel, frame]));
  const [width, height] = sprite.canvas;
  const across = width * sprite.frames.length;
  const pixels = Buffer.alloc((across * 4 + 1) * height);
  const records = Buffer.alloc(cels.length * bytesPerCel);

  cels.forEach(([cel, frame], at) => {
    const [x, y, wide, high] = [2, 4, 16, 18].map(offset => cel.readInt16LE(offset));
    const drawn = inflateSync(cel.subarray(20));

    for (let row = 0; row < high; row++) {
      const to = (y + row) * (across * 4 + 1) + 1 + (frame * width + x) * 4;

      drawn.copy(pixels, to, row * wide * 4, (row + 1) * wide * 4);
    }

    [0, 0, width, height, frame * width, 0].forEach((value, field) =>
      records.writeUInt16LE(value, at * bytesPerCel + field * 2),
    );
  });

  return { sprite, records, png: pngOf(pixels, across, height) };
}

export function smallOf(bytes: Buffer, frame: number, height: number): Buffer {
  let cel: Buffer | undefined;

  readSprite(bytes, (found, at) => {
    if (at === frame) cel = found;
  });

  if (!cel) throw new Error(`no picture in frame ${frame}`);

  const [wide, high] = [cel.readUInt16LE(16), cel.readUInt16LE(18)];
  const drawn = inflateSync(cel.subarray(20));
  const width = Math.round((wide * height) / high);
  const lines = Buffer.alloc((width * 4 + 1) * height);

  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const [left, right] = [x, x + 1].map(at => Math.floor((at * wide) / width));
      const [top, bottom] = [y, y + 1].map(at => Math.floor((at * high) / height));
      const sum = [0, 0, 0, 0];

      for (let row = top; row < bottom; row++)
        for (let column = left; column < right; column++) {
          const at = (row * wide + column) * 4;
          const cover = drawn[at + 3];

          for (const part of [0, 1, 2]) sum[part] += drawn[at + part] * cover;
          sum[3] += cover;
        }

      const to = y * (width * 4 + 1) + 1 + x * 4;

      for (const part of [0, 1, 2]) lines[to + part] = sum[3] ? Math.round(sum[part] / sum[3]) : 0;
      lines[to + 3] = Math.round(sum[3] / ((right - left) * (bottom - top)));
    }

  return pngOf(lines, width, height);
}

/** `lines` are rows of RGBA, each behind the byte that names its filter. */
function pngOf(lines: Buffer, width: number, height: number): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);

    out.writeUInt32BE(data.length);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);

    return out;
  };
  const header = Buffer.alloc(13);

  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header.set([8, 6], 8);

  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(lines)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
