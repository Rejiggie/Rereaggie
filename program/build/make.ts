import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs, promisify } from 'node:util';
import { bundled, entryOfProgram } from './bundle.ts';
import { icnsOf, infoOf } from './mac.ts';
import { filesOf } from './page.ts';
import { tarOf } from './tar.ts';
import { tried } from './try.ts';
import { dressed } from './windows.ts';

const run = promisify(execFile);
const root = resolve(import.meta.dirname, '../..');
const usage = `Makes the program that players download, for the system this runs on.

  --page <folder>      the built page (dist/page)
  --out <folder>       (dist/program)
  --server <address>   another server than jiggie.fun, to try the program without it`;

const { values } = parseArgs({
  options: {
    page: { type: 'string', default: join(root, 'dist/page') },
    out: { type: 'string', default: join(root, 'dist/program') },
    server: { type: 'string' },
    help: { type: 'boolean', default: false },
  },
});
const makers: Partial<Record<NodeJS.Platform, () => Promise<string>>> = {
  win32: forWindows,
  darwin: forMac,
  linux: forLinux,
};
const make = makers[process.platform];

if (values.help || !make || !existsSync(join(values.page, 'index.html'))) {
  console.error(usage);
  process.exit(values.help ? 0 : 2);
}

const { version, releases } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')) as {
  version: string;
  releases: string;
};
const icons = join(import.meta.dirname, '../icon');
const out = resolve(values.out);
const work = await mkdtemp(join(tmpdir(), 'rereaggie-'));

try {
  const page = Object.fromEntries(
    (await filesOf(values.page)).map(name => [`page/${name}`, resolve(values.page, name)]),
  );

  if (!page['page/licenses.txt'] && !values.server)
    throw new Error('The page has no licenses.txt: licenses/list.ts writes it.');

  await mkdir(out, { recursive: true });
  await writeFile(join(work, 'program.mjs'), await bundled(entryOfProgram));
  await writeFile(join(work, 'settings.json'), JSON.stringify({ version, releases, server: values.server }));
  await writeFile(
    join(work, 'sea.json'),
    JSON.stringify({
      main: 'program.mjs',
      mainFormat: 'module',
      executable: join(work, 'node'),
      output: join(work, 'made'),
      assets: { 'settings.json': 'settings.json', ...page },
      disableExperimentalSEAWarning: true,
      execArgvExtension: 'none',
    }),
  );

  const file = await make();
  const bytes = await readFile(file);

  console.log(`${file}, ${(bytes.length / 1e6).toFixed(1)} MB`);
  console.log(`sha256 ${createHash('sha256').update(bytes).digest('hex')}`);
} finally {
  await rm(work, { recursive: true, force: true });
}

async function forWindows(): Promise<string> {
  const looks = { name: 'Re:reaggie', maker: 'Rejiggie', version, file: 'Rereaggie.exe' };
  const icon = await readFile(join(icons, 'icon.ico'));
  const file = join(out, looks.file);

  await writeFile(join(work, 'node'), dressed(await readFile(process.execPath), { ...looks, icon }));
  await cp(await joined(), file);
  await tried(file);

  return file;
}

async function forLinux(): Promise<string> {
  const file = join(out, `rereaggie-linux-${process.arch}.tar.gz`);

  await cp(process.execPath, join(work, 'node'));

  const made = await joined();

  await tried(made);
  await writeFile(
    file,
    tarOf([{ name: 'rereaggie', bytes: await readFile(made), isProgram: true }], new Date()),
  );

  return file;
}

async function forMac(): Promise<string> {
  const app = join(work, 'Rereaggie.app');
  const program = join(app, 'Contents/MacOS/Rereaggie');
  const file = join(out, `rereaggie-macos-${process.arch}.zip`);
  const pictures = await Promise.all(['icon-128.png', 'icon.png'].map(name => readFile(join(icons, name))));

  await cp(process.execPath, join(work, 'node'));
  await run('codesign', ['--remove-signature', join(work, 'node')]);
  await mkdir(join(app, 'Contents/MacOS'), { recursive: true });
  await mkdir(join(app, 'Contents/Resources'));
  await writeFile(join(app, 'Contents/Info.plist'), infoOf(version));
  await writeFile(join(app, 'Contents/Resources/icon.icns'), icnsOf(pictures[0]!, pictures[1]!));
  await cp(await joined(), program);
  // Without at least a signature of nobody, a Mac with Apple's own processor starts no program.
  await run('codesign', ['--force', '--sign', '-', app]);
  await run('codesign', ['--verify', '--strict', app]);
  await tried(program);
  await rm(file, { force: true });
  await run('ditto', ['-c', '-k', '--keepParent', app, file]);

  return file;
}

async function joined(): Promise<string> {
  const made = join(work, 'made');

  await run(process.execPath, ['--build-sea', 'sea.json'], { cwd: work });

  const bytes = await readFile(made);

  // Node writes the name of the entry file into the program as it was given.
  for (const folder of [homedir(), work])
    if (bytes.includes(folder)) throw new Error('The program holds the name of a folder of this computer.');

  return made;
}
