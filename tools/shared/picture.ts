import { crc32, deflateSync } from 'node:zlib';

export function picture(width: number, height: number, number = 0): Buffer {
  const rows = Buffer.alloc((width * 3 + 1) * height);
  const turn = number * 0.7;

  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const at = y * (width * 3 + 1) + 1 + x * 3;
      const [across, down] = [x / width, y / height];
      const wave = Math.sin((across * 9 + down * 5 + turn) * Math.PI) * 0.5 + 0.5;
      const isLine = x % 60 < 2 || y % 60 < 2;

      rows[at] = isLine ? 24 : 40 + 200 * across;
      rows[at + 1] = isLine ? 24 : 40 + 200 * wave;
      rows[at + 2] = isLine ? 24 : 40 + 200 * (((down + number * 0.13) * 3) % 1);
    }

  return pngOf(width, height, rows);
}

export function pngOf(width: number, height: number, rows: Buffer): Buffer {
  const size = Buffer.alloc(13);

  size.writeUInt32BE(width, 0);
  size.writeUInt32BE(height, 4);
  size.set([8, 2, 0, 0, 0], 8);

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', size),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const whole = Buffer.alloc(body.length + 8);

  whole.writeUInt32BE(data.length, 0);
  body.copy(whole, 4);
  whole.writeUInt32BE(crc32(body), body.length + 4);

  return whole;
}
