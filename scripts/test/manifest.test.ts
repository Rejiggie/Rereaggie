import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { sizeOf } from '../picture-size.ts';

const root = join(import.meta.dirname, '../..');

interface Manifest {
  start_url: string;
  scope: string;
  icons: { src: string; sizes: string; purpose?: string }[];
}

test('the page can be installed wherever it stands: every icon is there, in the size it names', async () => {
  const { start_url, scope, icons } = JSON.parse(
    await readFile(join(root, 'public/manifest.json'), 'utf8'),
  ) as Manifest;

  assert.deepEqual([start_url, scope], ['./', './']);

  for (const { src, sizes } of icons) {
    const { width, height } = sizeOf(await readFile(join(root, 'art', src.replace('assets/', ''))))!;

    assert.equal(`${width}x${height}`, sizes, src);
  }

  assert.deepEqual(
    icons.filter(({ purpose }) => !purpose).map(({ sizes }) => sizes),
    ['192x192', '512x512'],
  );
});
