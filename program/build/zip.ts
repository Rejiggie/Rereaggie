import { crc32, deflateRawSync } from 'node:zlib';
import type { Packed } from './tar.ts';

const newYear2027 = ((2027 - 1980) << 9) | (1 << 5) | 1;
const inUtf8 = 0x0800;
const deflated = 8;

export function zipOf(files: readonly Packed[]): Buffer {
  const parts: Buffer[] = [];
  const entries: Buffer[] = [];
  let at = 0;

  for (const { name, bytes } of files) {
    const path = Buffer.from(name);
    const packed = deflateRawSync(bytes, { level: 9 });
    const facts = Buffer.alloc(26);

    facts.writeUInt16LE(20, 0);
    facts.writeUInt16LE(inUtf8, 2);
    facts.writeUInt16LE(deflated, 4);
    facts.writeUInt16LE(newYear2027, 8);
    facts.writeUInt32LE(crc32(bytes), 10);
    facts.writeUInt32LE(packed.length, 14);
    facts.writeUInt32LE(bytes.length, 18);
    facts.writeUInt16LE(path.length, 22);
    parts.push(Buffer.from('PK\x03\x04'), facts, path, packed);

    const rest = Buffer.alloc(14);

    rest.writeUInt32LE(at, 10);
    entries.push(Buffer.from('PK\x01\x02\x14\x00'), facts, rest, path);
    at += 4 + facts.length + path.length + packed.length;
  }

  const list = Buffer.concat(entries);
  const end = Buffer.alloc(18);

  end.writeUInt16LE(files.length, 4);
  end.writeUInt16LE(files.length, 6);
  end.writeUInt32LE(list.length, 8);
  end.writeUInt32LE(at, 12);

  return Buffer.concat([...parts, list, Buffer.from('PK\x05\x06'), end]);
}
