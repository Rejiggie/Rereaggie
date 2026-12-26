import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { type Art, folders, smallPictures, sounds, sprites } from './art-names.ts';
import { writeEmoteNames } from './emote-names.ts';
import { sizeOf } from './picture-size.ts';
import { readSprite, sheetOf, smallOf, stripOf } from './sprite.ts';

const root = join(import.meta.dirname, '..');
const theirs = join(root, 'node_modules/reaggie');
const ours = join(root, 'node_modules/rejiggie-client/assets');
const own = join(root, 'art');
const out = join(root, 'public/assets');
const smallHeight = 108;

interface ServedImage {
  kind: string;
  width?: number;
  height?: number;
  files: { file: string; width?: number; height?: number }[];
}

await writeEmoteNames();
await rm(out, { recursive: true, force: true });
await cp(ours, out, { recursive: true });
await cp(own, out, { recursive: true, filter: path => !path.endsWith('.md') });

await listOwn();

for (const [folder, names] of Object.entries(folders)) await takePictures(folder, names);

await takeSmallPictures();
await takeSprites();
await takeSounds();

async function listOwn() {
  for (const { name: folder } of (await readdir(own, { withFileTypes: true })).filter(at =>
    at.isDirectory(),
  )) {
    const list = await listOf(folder);

    for (const file of await readdir(join(own, folder))) {
      const size = sizeOf(await readFile(join(own, folder, file)));

      if (size) list[file] = { kind: 'copy', ...size, files: [{ file, ...size }] };
    }

    if (Object.keys(list).length) await writeList(folder, list);
  }
}

async function takePictures(folder: string, names: Art) {
  const list = await listOf(folder);

  for (const [name, from] of Object.entries(names)) {
    const bytes = await readFile(join(theirs, from));

    list[name] = await keep(folder, name, bytes);
  }

  await writeList(folder, list);
}

async function takeSmallPictures() {
  const list = await listOf('ui');

  for (const [name, { drawing, frame }] of Object.entries(smallPictures))
    list[name] = await keep('ui', name, smallOf(await readFile(join(theirs, drawing)), frame, smallHeight));

  await writeList('ui', list);
}

async function takeSprites() {
  const list = await listOf('sprites');

  for (const [name, { drawing, frames, sheet }] of Object.entries(sprites)) {
    const records = await readFile(join(theirs, frames));

    list[`${name}.png`] = await keep('sprites', `${name}.png`, await readFile(join(theirs, sheet)));

    list[`${name}-frames.bin`] = await keep('sprites', `${name}-frames.bin`, records);

    if (!drawing) continue;

    const sprite = sheetOf(readSprite(await readFile(join(theirs, drawing))), records);

    list[`${name}.json`] = await keep('sprites', `${name}.json`, Buffer.from(JSON.stringify(sprite)));
  }

  const portal = stripOf(await readFile(join(theirs, 'src/room/portal.aseprite')));

  list['portal.png'] = await keep('sprites', 'portal.png', portal.png);
  list['portal-frames.bin'] = await keep('sprites', 'portal-frames.bin', portal.records);
  list['portal.json'] = await keep('sprites', 'portal.json', Buffer.from(JSON.stringify(portal.sprite)));

  await writeList('sprites', list);
}

async function takeSounds() {
  await mkdir(join(out, 'sounds'), { recursive: true });

  for (const [name, from] of Object.entries(sounds)) await cp(join(theirs, from), join(out, 'sounds', name));
}

async function keep(folder: string, file: string, bytes: Buffer): Promise<ServedImage> {
  const size = sizeOf(bytes);

  await mkdir(dirname(join(out, folder, file)), { recursive: true });
  await writeFile(join(out, folder, file), bytes);

  return { kind: 'copy', ...size, files: [{ file, ...size }] };
}

async function listOf(folder: string): Promise<Record<string, ServedImage>> {
  return JSON.parse(await readFile(join(out, folder, 'images.json'), 'utf8').catch(() => '{}'));
}

async function writeList(folder: string, list: Record<string, ServedImage>) {
  await writeFile(join(out, folder, 'images.json'), JSON.stringify(list));
}
