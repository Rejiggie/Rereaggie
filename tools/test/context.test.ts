import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const project = join(import.meta.dirname, '../..');
const ownContext = /\.newContext\(|\.launchPersistentContext\(|\bbrowser\.newPage\(/;
const givenPage = /\btest\w*(\.\w+)*\([^;]*?async \(\{[^}]*\b(page|context|request)\b/;

test('every page of a check is opened by the one function that keeps it in the browser', () => {
  const files = ['e2e', 'tools'].flatMap(folder =>
    readdirSync(join(project, folder), { recursive: true, encoding: 'utf8' })
      .filter(name => name.endsWith('.ts'))
      .map(name => join(folder, name).replaceAll('\\', '/')),
  );
  const found = files.filter(file => {
    const text = readFileSync(join(project, file), 'utf8');

    return ownContext.test(text) || (file.startsWith('e2e/') && givenPage.test(text));
  });

  assert.ok(files.length > 20);
  assert.deepEqual(found, ['tools/shared/context.ts']);
});
