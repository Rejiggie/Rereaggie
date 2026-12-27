import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const root = join(import.meta.dirname, '../..');
const own = join(root, 'src/locale');
const theirs = join(root, 'node_modules/rejiggie-client/src/locale');
const files = readdirSync(own).filter(name => /^messages(\.[\w-]+)?\.json$/.test(name));

const textsIn = (folder: string, file: string) =>
  Object.keys(
    (JSON.parse(readFileSync(join(folder, file), 'utf8')) as { translations: Record<string, string> })
      .translations,
  );

test('every text of the page is there in every language', () => {
  const code = readdirSync(join(root, 'src/app'), { recursive: true, encoding: 'utf8' })
    .filter(name => /\.(ts|html)$/.test(name))
    .map(name => readFileSync(join(root, 'src/app', name), 'utf8'));
  const ids = new Set(code.flatMap(text => [...text.matchAll(/@@([\w.-]+)/g)].map(([, id]) => id)));

  assert.equal(files.length, 11);

  for (const file of files) {
    const known = new Set([...textsIn(own, file), ...textsIn(theirs, file)]);

    assert.deepEqual(
      [...ids].filter(id => !known.has(id)),
      [],
      file,
    );
  }
});
