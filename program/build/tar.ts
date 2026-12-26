import { gzipSync } from 'node:zlib';

export interface Packed {
  name: string;
  bytes: Buffer;
  isProgram?: boolean;
}

/** Keeps that a file is a program, which a zip made on Windows loses. */
export function tarOf(files: readonly Packed[], at: Date): Buffer {
  const parts = files.flatMap(({ name, bytes, isProgram }) => {
    const head = Buffer.alloc(512);
    const number = (value: number, from: number, size: number) =>
      head.write(`${value.toString(8).padStart(size - 1, '0')}\0`, from);

    if (Buffer.byteLength(name) > 99) throw new Error(`${name} is too long a name.`);

    head.write(name);
    number(isProgram ? 0o755 : 0o644, 100, 8);
    number(0, 108, 8);
    number(0, 116, 8);
    number(bytes.length, 124, 12);
    number(Math.floor(at.getTime() / 1000), 136, 12);
    head.fill(' ', 148, 156);
    head.write('0', 156);
    head.write('ustar\0' + '00', 257);
    number(
      head.reduce((sum, byte) => sum + byte, 0),
      148,
      7,
    );

    return [head, bytes, Buffer.alloc(-bytes.length & 511)];
  });

  return gzipSync(Buffer.concat([...parts, Buffer.alloc(1024)]), { level: 9 });
}
