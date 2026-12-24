import { deflateSync } from 'node:zlib';
import { ReplayRecord, readReplay } from '../../../app/room/replay/replay-file.m';

const sevenBits = (value: number): number[] =>
  value < 128 ? [value] : [(value & 127) | 128, ...sevenBits(value >>> 7)];

function packed(records: readonly ReplayRecord[]): Buffer {
  return deflateSync(
    Buffer.concat(
      records.map(({ at, message }) => {
        const body = typeof message === 'string' ? Buffer.from(message) : Buffer.from(message);

        return Buffer.concat([
          Buffer.from([
            ...sevenBits(at),
            ...(typeof message === 'string' ? [0] : []),
            ...sevenBits(body.length),
          ]),
          body,
        ]);
      }),
    ),
  );
}

function chunk(from: number, flags: number, records: readonly ReplayRecord[]): Buffer {
  const body = packed(records);
  const head = Buffer.alloc(20);

  [body.length, records.length, from, from, flags].forEach((value, at) => head.writeUInt32LE(value, at * 4));

  return Buffer.concat([head, body]);
}

const bytes = (...values: number[]) => new Uint8Array(values).buffer;
const fileOf = (...parts: Buffer[]) => new Uint8Array(Buffer.concat(parts)).buffer;
const mark = Buffer.from('JG2\0');

describe('readReplay', () => {
  it('reads chunks whose records count from the one before', async () => {
    const long = `{"type":"${'é'.repeat(200)}"}`;
    const file = fileOf(
      mark,
      chunk(0, 3, [{ at: 0, message: '{"type":"room"}' }]),
      chunk(300, 2, [
        { at: 0, message: bytes(3, 1, 0) },
        { at: 200, message: long },
        { at: 5, message: bytes(1) },
      ]),
    );

    expect(await readReplay(file)).toEqual([
      { at: 0, message: '{"type":"room"}' },
      { at: 300, message: bytes(3, 1, 0) },
      { at: 500, message: long },
      { at: 505, message: bytes(1) },
    ]);
  });

  it('leaves the index at the end alone', async () => {
    const body = chunk(4, 2, [{ at: 0, message: 'one' }]);
    const count = Buffer.alloc(4);

    count.writeUInt32LE(1);

    const file = fileOf(mark, body, Buffer.alloc(24, 1), count, Buffer.from('JG2I'));

    expect(await readReplay(file)).toEqual([{ at: 4, message: 'one' }]);
  });

  it('stops at a chunk that is cut off', async () => {
    const whole = chunk(0, 2, [{ at: 0, message: 'one' }]);

    expect(await readReplay(fileOf(mark, whole, whole.subarray(0, -3)))).toEqual([{ at: 0, message: 'one' }]);
  });

  it('reads the older file, one stream with every time from the start', async () => {
    const records = [
      { at: 1, message: 'one' },
      { at: 9, message: bytes(2, 3) },
    ];

    expect(await readReplay(fileOf(packed(records)))).toEqual(records);
  });

  it('refuses what is no replay', async () => {
    await expect(readReplay(fileOf(Buffer.from('<!doctype html>')))).rejects.toBeDefined();
  });
});
