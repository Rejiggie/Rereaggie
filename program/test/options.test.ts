import assert from 'node:assert/strict';
import { test } from 'node:test';
import { developerPort, programPort } from '../src/address.ts';
import { optionsFrom } from '../src/options.ts';

const known = { version: '1.0.0', releases: '', server: 'https://rooms.test' };
const read = (...given: string[]) => optionsFrom([...given, '--page', 'page'], known, false);

test('the address of the program never changes, and a server of your own never shares it', () => {
  assert.equal(programPort, 23544);
  assert.equal(read().port, programPort);
  assert.equal(read('--server', 'http://localhost:3000').port, developerPort);
  assert.equal(read('--server', 'http://127.0.0.1:3000/').port, developerPort);
  assert.equal(read('--port', '4400').port, 4400);
});

test('the packed program needs nothing and opens a window, the source opens none', () => {
  const packed = optionsFrom([], known, true);

  assert.equal(packed.server.origin, 'https://rooms.test');
  assert.equal(packed.folder, '/rereaggie/');
  assert.ok(packed.isWindow);
  assert.ok(!optionsFrom(['--no-window'], known, true).isWindow);
  assert.ok(!read().isWindow);
  assert.ok(read('--window').isWindow);
});

test('the direct line is taken unless it is turned off', () => {
  assert.ok(optionsFrom([], known, true).isDirect);
  assert.ok(!optionsFrom(['--no-direct'], known, true).isDirect);
});

test('a folder may be written with or without its slashes', () => {
  for (const name of ['try', '/try', 'try/']) assert.equal(read('--folder', name).folder, '/try/');

  assert.equal(read('--folder', '/').folder, '/');
});

test('what makes no sense is said', () => {
  assert.throws(() => read('--server', 'localhost:3000'), /isn't the address of a server/);
  assert.throws(() => read('--server', 'http://localhost:3000/room'), /isn't the address of a server/);
  assert.throws(() => read('--port', '99999'), /isn't a port/);
  assert.throws(() => optionsFrom([], known, false), /--page is missing/);
});
