import assert from 'node:assert/strict';
import { test } from 'node:test';
import { namesIn } from '../emote-names.ts';

test('of each emote only its name is taken, not the words to find it by', () => {
  const list = `export default [["one", "uno"], ["two"]] as [id: string, ...keywords: string[]][];`;

  assert.deepEqual(namesIn(list), ['one', 'two']);
});

test('a list of another shape gives no names', () => {
  assert.deepEqual(namesIn('export const emotes = {};'), []);
});
