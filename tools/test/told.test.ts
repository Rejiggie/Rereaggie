import assert from 'node:assert/strict';
import { test } from 'node:test';
import { differences, Told } from '../shared/told.ts';

function room(): Buffer {
  const text = Buffer.from(JSON.stringify({ boardWidth: 100, boardHeight: 100, rotation: true, sets: [] }));
  const head = Buffer.alloc(5);
  const count = Buffer.alloc(2);

  head[0] = 0x70;
  head.writeUInt32LE(text.length, 1);
  count.writeUInt16LE(4);

  return Buffer.concat([
    head,
    text,
    count,
    ...[0, 1, 2, 3].map(id => {
      const lump = Buffer.alloc(18);

      lump.writeUInt16LE(id, 0);
      lump.writeFloatLE(id * 10, 4);
      lump.writeUInt16LE(0, 12);
      lump.writeUInt16LE(1, 14);
      lump.writeUInt16LE(id, 16);

      return lump;
    }),
  ]);
}

function placed(opcode: number, id: number, x: number, y: number): Buffer {
  const message = Buffer.alloc(13);

  message[0] = opcode;
  message.writeUInt16LE(7, 1);
  message.writeUInt16LE(id, 3);
  message.writeFloatLE(x, 5);
  message.writeFloatLE(y, 9);

  return message;
}

function merged(kept: number, gone: number, x: number, y: number): Buffer {
  const message = Buffer.alloc(15);

  message[0] = 0x06;
  message.writeUInt16LE(kept, 3);
  message.writeUInt16LE(gone, 5);
  message.writeFloatLE(x, 7);
  message.writeFloatLE(y, 11);

  return message;
}

function told(...messages: (string | Buffer)[]): Told {
  const all = new Told();

  for (const message of [room(), ...messages]) all.read(message);

  return all;
}

test('two boards that were told the same are the same', () => {
  const [one, other] = [told(placed(0x03, 1, 50, 60)), told(placed(0x02, 1, 5, 6), placed(0x03, 1, 50, 60))];

  assert.equal(one.lumps.length, 4);
  assert.deepEqual(differences(one.lumps, other.lumps), []);
});

test('a missed move, a missed join and a missed turn are told apart', () => {
  const turn = Buffer.from([0x07, 7, 0, 2, 0, 1]);

  assert.deepEqual(differences(told(placed(0x03, 1, 50, 60)).lumps, told().lumps), [
    '0:1 lies at 50,60 and at 10,0',
  ]);
  assert.equal(differences(told(merged(0, 1, 5, 0)).lumps, told().lumps).length, 3);
  assert.deepEqual(differences(told(turn).lumps, told().lumps), ['0:2 is turned otherwise']);
});

test('a joined lump answers to both numbers', () => {
  const all = told(merged(0, 1, 5, 0), placed(0x03, 0, 70, 70), placed(0x03, 1, 80, 80));

  assert.deepEqual(all.lumpOf(0), all.lumpOf(1));
  assert.deepEqual(all.lumpOf(0)?.pieces, [0, 1]);
  assert.equal(all.lumpOf(1)?.x, 80);
  assert.equal(all.unknown.size, 0);
});

test('what a player does carries the name they had then', () => {
  const heard: string[] = [];
  const all = told(JSON.stringify({ type: 'users', users: [{ id: 7, name: 'Juno' }] }));

  all.onDoing = ({ kind, name, piece }) => heard.push(`${name} ${kind} ${piece}`);
  all.read(placed(0x01, 3, 1, 1));
  all.read(placed(0x03, 3, 2, 2));
  assert.deepEqual(heard, ['Juno pick 0:3', 'Juno drop 0:3']);
});

test('selecting is told apart from what moves', () => {
  const doings: string[] = [];
  const markings: string[] = [];
  const all = told('{"type":"users","users":[{"id":7,"name":"Juno"}]}');

  all.onDoing = ({ kind }) => doings.push(kind);
  all.onMarking = ({ kind, name, piece }) => markings.push(`${name} ${kind} ${piece}`);
  all.read(Buffer.from([0x04, 7, 0, 1, 0, 2, 0]));
  all.read(Buffer.from([0x05, 7, 0, 1, 0]));

  assert.deepEqual(doings, []);
  assert.deepEqual(markings, ['Juno select 0:1', 'Juno select 0:2', 'Juno deselect 0:1']);
});
