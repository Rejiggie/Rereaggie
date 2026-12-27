import { spawnSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

interface Messages {
  locale: string;
  translations: Record<string, string>;
}

const root = join(import.meta.dirname, '..');
const found = join(root, '.angular/texts/messages.json');
const ng = join(root, 'node_modules/@angular/cli/bin/ng.js');
const { status } = spawnSync(process.execPath, [ng, 'extract-i18n'], { cwd: root, stdio: 'inherit' });

if (status !== 0) process.exit(status ?? 1);

const all = await read(found);
const theirs = await read(join(root, 'node_modules/rejiggie-client/src/locale/messages.json'));
const own = Object.entries(all.translations).filter(([id]) => !(id in theirs.translations));

await writeFile(
  join(root, 'src/locale/messages.json'),
  `${JSON.stringify({ ...all, translations: Object.fromEntries(own) }, undefined, 2)}\n`,
);
console.log(`${own.length} texts of this page; the others come with rejiggie-client.`);

async function read(file: string): Promise<Messages> {
  return JSON.parse(await readFile(file, 'utf8'));
}
