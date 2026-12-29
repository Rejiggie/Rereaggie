import assert from 'node:assert/strict';
import { once } from 'node:events';
import { type AddressInfo, connect, createServer, type Socket } from 'node:net';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { Line, type Place } from '../shared/line.ts';

const echo = createServer(socket => socket.on('error', () => undefined).pipe(socket));
let line: Line;
let place: Place;

before(async () => {
  await new Promise<void>(done => echo.listen(0, '127.0.0.1', done));
});

beforeEach(async () => {
  line = new Line({ host: '127.0.0.1', port: (echo.address() as AddressInfo).port });
  place = await line.listen();
});

afterEach(() => line.close());

after(() => echo.close());

const closing = (socket: Socket) => new Promise(done => socket.once('close', done));

async function dial(): Promise<{ socket: Socket; heard: () => string }> {
  const socket = connect(place);
  let heard = '';

  socket.on('data', part => (heard += String(part)));
  socket.on('error', () => undefined);
  await once(socket, 'connect');

  return { socket, heard: () => heard };
}

/** However slow this computer is: only what never arrives, or arrives wrong, fails. */
async function arrives(heard: () => string, text: string) {
  for (const until = Date.now() + 20_000; heard().length < text.length && Date.now() < until;)
    await sleep(10);

  assert.equal(heard(), text);
}

test('a good line carries both ways and in order', async () => {
  const { socket, heard } = await dial();

  line.slow(5, 20);
  for (const word of ['a', 'b', 'c', 'd']) {
    socket.write(word);
    await sleep(3);
  }
  await arrives(heard, 'abcd');
});

test('a stalled line holds what was sent until it flows again', async () => {
  const { socket, heard } = await dial();

  line.stall();
  socket.write('held');
  await sleep(80);
  assert.equal(heard(), '');
  line.mend();
  await arrives(heard, 'held');
});

test('a cut line ends what is open and refuses what is new, until it is mended', async () => {
  const { socket } = await dial();
  const closed = closing(socket);

  line.cut();
  await closed;

  const refused = connect(place);

  refused.on('error', () => undefined);
  await closing(refused);
  line.mend();

  const { socket: again, heard } = await dial();

  again.write('back');
  await arrives(heard, 'back');
});

test('a line that loses data swallows it before it breaks', async () => {
  const { socket, heard } = await dial();
  const closed = closing(socket);
  const losing = line.lose(100);

  socket.write('gone');
  await closed;
  await losing;
  assert.equal(heard(), '');
});

test('after a change of network the old connection is silent and stays open, and a new one works', async () => {
  const { socket, heard } = await dial();

  line.desert();
  socket.write('nobody hears this');
  await sleep(80);
  assert.equal(heard(), '');
  assert.equal(socket.destroyed, false);

  const { socket: fresh, heard: heardAnew } = await dial();

  fresh.write('hello');
  await arrives(heardAnew, 'hello');
});
