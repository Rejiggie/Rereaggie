import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { optionsOf, someOf } from '../shared/options.ts';

const usual = process.argv;
let said: string[];

beforeEach(() => {
  said = [];
  mock.method(console, 'error', (text: string) => said.push(text));
  mock.method(process, 'exit', (code: number) => {
    throw new Error(`exit ${code}`);
  });
});

afterEach(() => {
  mock.restoreAll();
  process.argv = usual;
});

function given(...words: string[]) {
  process.argv = ['node', 'check', '--server', 'http://localhost:8080', ...words];

  return optionsOf('', { minutes: 25, with: 'mouse' }, { minutes: '', with: '' });
}

test('a number is read as one', () => {
  assert.equal(given('--minutes', '0.5').minutes, 0.5);
  assert.equal(given().minutes, 25);
});

test('what is no number is refused, as a check would end at once and find nothing wrong', () => {
  for (const word of ['abc', '', '5m']) assert.throws(() => given('--minutes', word), /exit 2/);

  assert.equal(said[0], '--minutes must be a number, not "abc"');
});

test('a server elsewhere is refused', () => {
  assert.throws(() => given('--server', 'https://example.com'), /exit 2/);
});

test('a word that the check does not know is refused', () => {
  const all = { mouse: 1, keys: 1 };

  assert.deepEqual(someOf('with', 'keys,mouse', all), ['keys', 'mouse']);
  assert.throws(() => someOf('with', 'mouse,kyes', all), /exit 2/);
  assert.deepEqual(said, ['--with is some of mouse,keys']);
});
