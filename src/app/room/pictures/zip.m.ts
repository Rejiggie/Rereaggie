export interface ZipFile {
  name: string;
  bytes: Uint8Array<ArrayBuffer>;
}

const localHeader = 0x04034b50;
const listedHeader = 0x02014b50;
const endHeader = 0x06054b50;

const version = 20;
const namesInUtf8 = 0x0800;

/** The first of January 1980, the earliest day a zip can name. */
const day = 0x21;

const crcOf = Array.from({ length: 256 }, (_, byte) => {
  let crc = byte;

  for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;

  return crc >>> 0;
});

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;

  for (const byte of bytes) crc = (crc >>> 8) ^ crcOf[(crc ^ byte) & 0xff];

  return (crc ^ 0xffffffff) >>> 0;
}

/** A zip of files kept as they are: pictures and videos get no smaller. */
export function zipOf(files: readonly ZipFile[]): Uint8Array<ArrayBuffer>[] {
  const parts: Uint8Array<ArrayBuffer>[] = [];
  const listed: Uint8Array<ArrayBuffer>[] = [];
  let at = 0;

  for (const { name, bytes } of files) {
    const named = new TextEncoder().encode(name);
    const facts = [version, namesInUtf8, 0, 0, day];
    const sizes = [crc32(bytes), bytes.length, bytes.length];
    const header = written([[localHeader], facts, sizes, [named.length, 0]], [4, 2, 4, 2]);

    listed.push(
      written(
        [[listedHeader], [version, ...facts], sizes, [named.length, 0, 0, 0, 0], [0, at]],
        [4, 2, 4, 2, 4],
      ),
      named,
    );
    parts.push(header, named, bytes);
    at += header.length + named.length + bytes.length;
  }

  const length = listed.reduce((sum, part) => sum + part.length, 0);
  const end = written([[endHeader], [0, 0, files.length, files.length], [length, at], [0]], [4, 2, 4, 2]);

  return [...parts, ...listed, end];
}

function written(groups: readonly (readonly number[])[], widths: readonly number[]): Uint8Array<ArrayBuffer> {
  const length = groups.reduce((sum, group, index) => sum + group.length * widths[index], 0);
  const bytes = new Uint8Array(length);
  const view = new DataView(bytes.buffer);
  let at = 0;

  for (const [index, group] of groups.entries())
    for (const value of group) {
      if (widths[index] === 4) view.setUint32(at, value, true);
      else view.setUint16(at, value, true);

      at += widths[index];
    }

  return bytes;
}

export function picturesOf(
  sets: readonly { image?: string; image2?: string }[],
): { image: string; name: string }[] {
  const images = new Set(sets.flatMap(({ image, image2 }) => [image, image2]).filter(image => !!image));

  return [...images].map((image, at) => ({
    image: image as string,
    name: `${at + 1}.${/\.([a-z0-9]{1,5})$/i.exec(image as string)?.[1] ?? 'png'}`,
  }));
}

export function fileNameOf(title: string): string {
  return (
    title
      .replace(/[\\/:*?"<>|\p{Cc}\s]+/gu, ' ')
      .trim()
      .slice(0, 80) || 'jiggie'
  );
}
