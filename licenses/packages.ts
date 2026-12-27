import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';

export interface Used {
  name: string;
  version: string;
  license: string;
  source?: string;
  isDirect: boolean;
  /** Only installed on some systems, so that the list on another one doesn't have it. */
  isForOneSystem: boolean;
}

interface Description {
  os?: string[];
  cpu?: string[];
  name: string;
  version: string;
  license?: string | { type?: string };
  licenses?: { type?: string }[];
  repository?: string | { url?: string };
  homepage?: string;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
}

const open = new Set([
  ...['0BSD', 'Apache-2.0', 'BlueOak-1.0.0', 'BSD', 'BSD-2-Clause', 'BSD-3-Clause', 'CC-BY-3.0', 'CC-BY-4.0'],
  ...[
    'CC0-1.0',
    'ISC',
    'MIT',
    'MIT-0',
    'MPL-2.0',
    'OFL-1.1',
    'Python-2.0',
    'Unicode-3.0',
    'Unlicense',
    'WTFPL',
  ],
]);

export function isOpen(license: string): boolean {
  const words = license.replace(/[()]/g, ' ').trim();

  if (/ OR /.test(words)) return words.split(/ OR /).some(isOpen);

  return words.split(/ AND /).every(word => open.has(word.trim()));
}

/** `apart` are packages whose files are used without what they need themselves; `others.json` tells about those. */
export function packagesOf(root: string, apart: readonly string[] = []): Used[] {
  const found = new Map<string, Used>();
  const { dependencies = {}, devDependencies = {} } = describe(root);

  const add = (name: string, from: string, isDirect: boolean, isNeeded: boolean, asked = '') => {
    if (apart.includes(name)) return;

    const folder = folderOf(name, from);

    if (!folder) {
      if (isNeeded) throw new Error(`${name} isn't installed.`);

      return;
    }
    const known = found.get(folder);

    if (known) {
      known.isDirect ||= isDirect;

      return;
    }

    const about = describe(folder);

    found.set(folder, {
      name: about.name,
      version: about.version,
      license: licenseOf(about),
      source: sourceOf(about, asked.startsWith('file:')),
      isDirect,
      isForOneSystem: !!(about.os ?? about.cpu),
    });
    for (const inner of Object.keys(about.dependencies ?? {})) add(inner, folder, false, true);
    for (const inner of Object.keys(about.optionalDependencies ?? {})) add(inner, folder, false, false);
  };

  for (const [name, asked] of Object.entries(dependencies)) add(name, root, true, true, asked);
  for (const name of Object.keys(devDependencies)) add(name, root, false, true);

  return [...found.values()].sort(
    (a, b) => a.name.localeCompare(b.name, 'en') || a.version.localeCompare(b.version, 'en'),
  );
}

function folderOf(name: string, from: string): string | undefined {
  for (let at = from; ; at = dirname(at)) {
    const folder = join(at, 'node_modules', name);

    if (existsSync(join(folder, 'package.json'))) return realpathSync(folder);
    if (dirname(at) === at) return undefined;
  }
}

function describe(folder: string): Description {
  return JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')) as Description;
}

function licenseOf({ license, licenses }: Description): string {
  if (typeof license === 'string') return license;

  return license?.type ?? licenses?.map(({ type }) => type).join(' OR ') ?? 'none named';
}

function sourceOf({ repository, homepage, name }: Description, isOnlyHere: boolean): string | undefined {
  const given = typeof repository === 'string' ? repository : (repository?.url ?? homepage ?? '');
  const short = /^(?:github:)?([\w.-]+\/[\w.-]+)$/.exec(given)?.[1];

  if (short) return `https://github.com/${short}`;

  const address = given
    .replace(/^git\+/, '')
    .replace(/^(git|ssh):\/\/(git@)?/, 'https://')
    .replace(/^git@([^:]+):/, 'https://$1/')
    .replace(/\.git$/, '');

  if (address.startsWith('http')) return address;

  return isOnlyHere ? undefined : `https://www.npmjs.com/package/${name}`;
}
