import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  encodeFlips,
  encodeHeartbeat,
  encodeJoin,
  encodeRots,
  readFlips,
  readGroupIds,
  readMerge,
  readMessage,
  readPlacements,
  readRoomSync,
  readRots,
  senderOf,
} from '../../app/transport/codec.m';

interface Recording {
  room: string;
  cols: number;
  rows: number;
  watcherId: number;
  actorId: number;
  frames: { t: number; text?: string; binary?: string }[];
}

function recording(name = 'recorded-room'): Recording {
  return JSON.parse(readFileSync(join(__dirname, `../fixtures/${name}.json`), 'utf8')) as Recording;
}

function frameData(frame: Recording['frames'][number]): string | ArrayBuffer {
  if (frame.text !== undefined) return frame.text;

  return new Uint8Array(Buffer.from(frame.binary ?? '', 'base64')).buffer;
}

describe('Reaggie codec', () => {
  const messages = () => recording().frames.map(frame => readMessage(frameData(frame)));

  it('reads every recorded frame by its type or opcode', () => {
    expect(messages().map(message => message.type)).toEqual([
      'version',
      'me',
      'users',
      'room',
      'ready',
      'users',
      'update',
      '0x01',
      '0x02',
      '0x02',
      '0x03',
      '0x01',
      '0x03',
      '0x06',
      '0x01',
      '0x03',
      '0x04',
      '0x05',
      '0x08',
      '0x09',
      '0x0b',
      'chat',
      '0x0b',
      '0x02',
      'users',
    ]);
  });

  it('reads a move, a merge and a lock as the server writes them', () => {
    const all = messages();

    expect(senderOf(all[8].view!)).toBe(2);
    expect(readPlacements(all[8].view!)).toEqual([{ id: 0, x: 500, y: 400 }]);
    expect(readMerge(all[13].view!)).toMatchObject({ kept: 0, merged: 1, y: 420 });
    expect(readGroupIds(all[18].view!)).toEqual([6]);
    expect(all[21].text).toMatchObject({ id: 2, name: 'k-actor', message: 'hello from k' });
  });

  it('keeps a message it cannot read rather than failing', () => {
    expect(readMessage(new Uint8Array([0x99, 1, 0]).buffer)).toMatchObject({ type: '0x99', opcode: 0x99 });
    expect(readMessage(new ArrayBuffer(0))).toEqual({ type: 'empty' });
    expect(readMessage('{"type":"somethingnew"}')).toMatchObject({ type: 'somethingnew' });
    expect(readMessage('not json')).toEqual({ type: 'text' });
    expect(readMessage('null')).toEqual({ type: 'text' });
  });

  it('reads since when groups rot, also in the first message of the room', () => {
    const news = new DataView(new ArrayBuffer(21));

    news.setUint8(0, 0x61);
    [3, 9].forEach((id, at) => {
      news.setUint16(1 + at * 10, id, true);
      news.setFloat64(3 + at * 10, 1000 + id, true);
    });

    expect(readRots(news)).toEqual([
      { id: 3, rotp: 1003 },
      { id: 9, rotp: 1009 },
    ]);

    const text = new TextEncoder().encode(JSON.stringify({ name: 'rot', ext: { rotting: true }, sets: [] }));
    const sync = new DataView(new ArrayBuffer(7 + text.length + 2 * 26));

    sync.setUint8(0, 0x70);
    sync.setUint32(1, text.length, true);
    new Uint8Array(sync.buffer).set(text, 5);
    sync.setUint16(5 + text.length, 2, true);
    [5000, NaN].forEach((since, index) => {
      const at = 7 + text.length + index * 26;

      sync.setUint16(at, index, true);
      sync.setUint16(at + 14, 1, true);
      sync.setFloat64(at + 16, since, true);
      sync.setUint16(at + 24, index, true);
    });

    const groups = readRoomSync(sync)?.groups;

    expect(groups?.map(({ indices, rotp }) => [indices, rotp])).toEqual([
      [[0], 5000],
      [[1], undefined],
    ]);
  });

  it('writes since when pieces fade, and where flipped ones lie, as it reads them', () => {
    const rots = [
      { id: 3, rotp: 5000 },
      { id: 9, rotp: NaN },
    ];
    const flips = [
      { id: 4, f: true, x: 12, y: 34 },
      { id: 5, f: false, x: 1, y: 2, asOne: true },
    ];

    expect(readRots(new DataView(encodeRots(rots as never)))).toEqual(rots);
    expect(readFlips(new DataView(encodeFlips(1, flips)))).toEqual(flips);
  });

  it('answers the heartbeat with the client id and its clock', () => {
    const view = new DataView(encodeHeartbeat(7, 1234.5));

    expect(view.byteLength).toBe(11);
    expect(view.getUint8(0)).toBe(0x0b);
    expect(view.getUint16(1, true)).toBe(7);
    expect(view.getFloat64(3, true)).toBe(1234.5);
  });

  it('joins a room as the player', () => {
    const join = { name: 'Watcher', color: '#123456', secret: '', token: '', ts: 0, bingoToken: '' };

    expect(JSON.parse(encodeJoin('abc123', join))).toEqual({ type: 'user', room: 'abc123', ...join });
  });
});
