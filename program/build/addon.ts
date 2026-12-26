import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { withoutManifest } from '../src/page-files.ts';
import { bundled } from './bundle.ts';
import { filesOf } from './page.ts';
import type { Packed } from './tar.ts';
import { zipOf } from './zip.ts';

const root = resolve(import.meta.dirname, '..');
const project = resolve(root, '..');

export async function addonFiles(page: string, site: string, version: string): Promise<Packed[]> {
  const read = (path: string) => readFile(join(root, path));
  const { hostname } = new URL(site);
  const manifest = {
    ...(JSON.parse((await read('addon/manifest.json')).toString()) as object),
    version,
    host_permissions: [`${new URL(site).protocol}//${hostname}/*`],
  };
  const icons = Object.values((manifest as unknown as { icons: Record<string, string> }).icons);
  const button = `const site = ${JSON.stringify(site)};\n${await bundled(join(root, 'addon/button.ts'))}`;
  const files = await Promise.all(
    (await filesOf(page)).map(async name => {
      const bytes = await readFile(join(page, name));

      return { name: `rereaggie/${name}`, bytes: name === 'index.html' ? indexFor(bytes, site) : bytes };
    }),
  );

  return [
    { name: 'manifest.json', bytes: Buffer.from(JSON.stringify(manifest, null, 2)) },
    { name: 'button.js', bytes: Buffer.from(button) },
    ...(await Promise.all(icons.map(async name => ({ name, bytes: await read(name) })))),
    ...files,
  ];
}

/** A page of an add-on may hold no script itself, only name one; its address must keep the name of a file; and it isn't that of the rooms. */
export function indexFor(index: Buffer, site: string): Buffer {
  const rooms = `${site} ${site.replace(/^http/, 'ws')}`;
  const text = [
    ['<head>', `<head><meta name="reaggie-origin" content="${site}">`],
    ['<base href="./"', '<base href="index.html"'],
    ["img-src 'self'", `img-src 'self' ${site}`],
    ["media-src 'self'", `media-src 'self' ${site}`],
    ["connect-src 'self'", `connect-src 'self' ${rooms}`],
  ].reduce((page, [part, wider]) => {
    if (page.split(part!).length !== 2) throw new Error(`The page must hold "${part}" once.`);

    return page.replace(part!, wider!);
  }, withoutManifest(index.toString()));

  if (/<script(?![^>]*\ssrc=)/.test(text) || /\son\w+="/.test(text.replace(/<style[\s\S]*?<\/style>/g, '')))
    throw new Error('The page holds a script of its own, which no add-on may run.');

  return Buffer.from(text);
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      page: { type: 'string', default: join(project, 'dist/page') },
      out: { type: 'string', default: join(project, 'dist/addon') },
      server: { type: 'string', default: 'https://jiggie.fun' },
    },
  });

  if (!existsSync(join(values.page, 'index.html'))) {
    console.error(
      'node program/build/addon.ts [--page <folder with the built page>] [--out <folder>] [--server <address>]',
    );
    process.exit(2);
  }

  const { version } = JSON.parse(await readFile(join(project, 'package.json'), 'utf8')) as {
    version: string;
  };
  const zip = zipOf(await addonFiles(values.page, new URL(values.server).origin, version));
  const file = join(values.out, 'rereaggie-addon.zip');

  await mkdir(values.out, { recursive: true });
  await writeFile(file, zip);
  console.log(`${file}, ${(zip.length / 1e6).toFixed(1)} MB`);
}
