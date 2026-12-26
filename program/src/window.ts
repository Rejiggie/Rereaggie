import { execFile, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';
import { promisify } from 'node:util';

export interface Browser {
  program: string;
  data: string;
}

export type Opening = 'window' | 'tab';

type Environment = Record<string, string | undefined>;

export interface Surroundings {
  platform: NodeJS.Platform;
  environment: Environment;
  home: string;
  isThere(path: string): boolean;
}

const here: Surroundings = {
  platform: process.platform,
  environment: process.env,
  home: homedir(),
  isThere: existsSync,
};

export function browsersOf({ platform, environment, home }: Surroundings): Browser[] {
  if (platform === 'win32') {
    const local = environment['LOCALAPPDATA'] ?? join(home, 'AppData', 'Local');
    const roots = [environment['ProgramFiles(x86)'], environment['ProgramFiles'], local].filter(
      root => root !== undefined,
    );

    return [
      ['Microsoft\\Edge', 'msedge.exe'],
      ['Google\\Chrome', 'chrome.exe'],
      ['BraveSoftware\\Brave-Browser', 'brave.exe'],
      ['Vivaldi', 'vivaldi.exe'],
      ['Chromium', 'chrome.exe'],
    ].flatMap(([folder, name]) =>
      roots.map(root => ({
        program: `${root}\\${folder}\\Application\\${name}`,
        data: `${local}\\${folder}\\User Data`,
      })),
    );
  }

  if (platform === 'darwin')
    return [
      ['Google Chrome', 'Google/Chrome'],
      ['Microsoft Edge', 'Microsoft Edge'],
      ['Brave Browser', 'BraveSoftware/Brave-Browser'],
      ['Vivaldi', 'Vivaldi'],
      ['Chromium', 'Chromium'],
    ].flatMap(([name, data]) =>
      ['/Applications', `${home}/Applications`].map(folder => ({
        program: `${folder}/${name}.app`,
        data: `${home}/Library/Application Support/${data}`,
      })),
    );

  const folders = (environment['PATH'] ?? '').split(delimiter).filter(Boolean);
  const config = environment['XDG_CONFIG_HOME'] || `${home}/.config`;

  return [
    ['google-chrome-stable', 'google-chrome'],
    ['google-chrome', 'google-chrome'],
    ['chromium', 'chromium'],
    ['chromium-browser', 'chromium'],
    ['microsoft-edge-stable', 'microsoft-edge'],
    ['microsoft-edge', 'microsoft-edge'],
    ['brave-browser', 'BraveSoftware/Brave-Browser'],
    ['brave', 'BraveSoftware/Brave-Browser'],
    ['vivaldi-stable', 'vivaldi'],
    ['vivaldi', 'vivaldi'],
  ].flatMap(([name, data]) =>
    folders.map(folder => ({ program: `${folder}/${name}`, data: `${config}/${data}` })),
  );
}

export function commandFor(
  { program, data }: Browser,
  address: string,
  around = here,
  as: Opening = 'window',
): [string, string[]] {
  const profile = around.isThere(join(data, 'Default')) ? ['--profile-directory=Default'] : [];
  const asked = [as === 'tab' ? address : `--app=${address}`, ...profile];

  return around.platform === 'darwin'
    ? ['/usr/bin/open', ['-n', '-a', program, '--args', ...asked]]
    : [program, asked];
}

export function tabCommand(address: string, { platform }: Surroundings = here): [string, string[]] {
  if (platform === 'win32') return ['rundll32.exe', ['url.dll,FileProtocolHandler', address]];

  return [platform === 'darwin' ? '/usr/bin/open' : 'xdg-open', [address]];
}

/** The browser of last time stays the one that is used, because each keeps its own accounts and settings. */
export async function chosenBrowser(
  around = here,
  usual: () => Promise<string> = () => usualProgram(around),
): Promise<Browser | undefined> {
  const known = browsersOf(around).filter(({ program }) => around.isThere(program));
  const kept = keptIn(memoryOf(around, 'browser.txt'));
  const same = (path: string) =>
    known.find(({ program }) => program.toLowerCase() === path.trim().toLowerCase());

  return same(kept) ?? same(await usual()) ?? known[0];
}

/** A tab goes where the computer's links go, unless that is a browser that can show the window too. */
export async function browserForTab(
  around = here,
  usual: () => Promise<string> = () => usualProgram(around),
): Promise<Browser | undefined> {
  const named = (await usual()).trim().toLowerCase();

  if (!browsersOf(around).some(({ program }) => program.toLowerCase() === named)) return undefined;

  return chosenBrowser(around, async () => named);
}

export async function openWindow(address: string): Promise<void> {
  await openIn(await chosenBrowser(), address, 'window');
}

export async function openPage(address: string, as = keptOpening()): Promise<void> {
  if (as === 'window') return openWindow(address);

  await openIn(await browserForTab(), address, 'tab');
}

async function openIn(browser: Browser | undefined, address: string, as: Opening): Promise<void> {
  if (browser && (await started(commandFor(browser, address, here, as))))
    return keep('browser.txt', browser.program);
  if (!(await started(tabCommand(address)))) console.log(`Re:reaggie: ${address}`);
}

export function keptOpening(around = here): Opening {
  return keptIn(memoryOf(around, 'opens-in.txt')).trim() === 'window' ? 'window' : 'tab';
}

export function keepOpening(as: Opening, around = here) {
  keep('opens-in.txt', as, around);
}

function memoryOf({ platform, environment, home }: Surroundings, name: string): string {
  if (platform === 'win32')
    return join(environment['LOCALAPPDATA'] ?? join(home, 'AppData', 'Local'), 'Rereaggie', name);
  if (platform === 'darwin') return join(home, 'Library', 'Application Support', 'Rereaggie', name);

  return join(environment['XDG_STATE_HOME'] || join(home, '.local', 'state'), 'rereaggie', name);
}

function keptIn(file: string): string {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}

function keep(name: string, text: string, around = here) {
  const file = memoryOf(around, name);

  try {
    mkdirSync(join(file, '..'), { recursive: true });
    writeFileSync(file, text);
  } catch {
    return;
  }
}

async function usualProgram({ platform }: Surroundings): Promise<string> {
  if (platform !== 'win32') return '';

  try {
    const [, kind] = /ProgId\s+REG_SZ\s+(\S+)/.exec(
      await registry(
        'HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\https\\UserChoice',
      ),
    )!;
    const [, program] = /REG_SZ\s+"([^"]+)"/.exec(await registry(`HKCR\\${kind}\\shell\\open\\command`))!;

    return program ?? '';
  } catch {
    return '';
  }
}

async function registry(key: string): Promise<string> {
  const { stdout } = await promisify(execFile)('reg.exe', ['query', key], { windowsHide: true });

  return stdout;
}

export function started([program, asked]: [string, string[]]): Promise<boolean> {
  return new Promise(done => {
    const child = spawn(program, asked, { detached: true, stdio: 'ignore' });

    child.once('error', () => done(false));
    child.once('spawn', () => {
      child.unref();
      done(true);
    });
  });
}
