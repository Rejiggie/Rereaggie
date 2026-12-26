import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { basename, join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { bundled } from '../program/build/bundle.ts';
import { zipOf } from '../program/build/zip.ts';

const usage = `Makes the folder and the zip for a subdomain beside Reaggie: the built page, a way to try it on localhost, and the button.

  node site/make.ts
    --page <folder>   the built page   (dist/page)
    --out <folder>    (dist/site)`;

const root = resolve(import.meta.dirname, '..');
const { values } = parseArgs({
  options: {
    page: { type: 'string', default: join(root, 'dist/page') },
    out: { type: 'string', default: join(root, 'dist/site') },
    help: { type: 'boolean', default: false },
  },
});

if (values.help || !existsSync(join(values.page, 'index.html'))) {
  console.log(usage);
  process.exit(values.help ? 0 : 2);
}

const { version } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')) as { version: string };
const name = `rereaggie-site-${version}`;
const folder = join(values.out, name);

await rm(folder, { recursive: true, force: true });
await mkdir(folder, { recursive: true });
await cp(values.page, join(folder, 'rereaggie'), { recursive: true });
await writeFile(join(folder, 'try.mjs'), await bundled(join(import.meta.dirname, 'try.ts')));

for (const file of ['site/README.md', 'site/open-in-rereaggie.patch', 'LICENSE'])
  await cp(join(root, file), join(folder, basename(file)));

const names = (await readdir(folder, { recursive: true, withFileTypes: true }))
  .filter(entry => entry.isFile())
  .map(entry => relative(values.out, join(entry.parentPath, entry.name)).replaceAll('\\', '/'))
  .sort();
const zip = zipOf(
  await Promise.all(names.map(async file => ({ name: file, bytes: await readFile(join(values.out, file)) }))),
);

await writeFile(`${folder}.zip`, zip);

console.log(`${names.length} files in ${folder}`);
console.log(
  `${name}.zip: ${(zip.length / 1e6).toFixed(1)} MB, sha256 ${createHash('sha256').update(zip).digest('hex')}`,
);
