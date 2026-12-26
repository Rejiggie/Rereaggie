import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import {
  browserForTab,
  browsersOf,
  chosenBrowser,
  commandFor,
  keepOpening,
  keptOpening,
  type Surroundings,
  tabCommand,
} from '../src/window.ts';

const address = 'http://localhost:23544/rereaggie/';
const around = (platform: NodeJS.Platform, there: string[], environment = {}): Surroundings => ({
  platform,
  environment,
  home: platform === 'win32' ? 'C:\\Users\\juno' : '/home/juno',
  isThere: path => there.map(name => name.replaceAll('\\', '/')).includes(path.replaceAll('\\', '/')),
});
const windows = {
  LOCALAPPDATA: 'C:\\Local',
  ProgramFiles: 'C:\\Programs',
  'ProgramFiles(x86)': 'C:\\Programs (x86)',
};
const edge = 'C:\\Programs (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const brave = 'C:\\Local\\BraveSoftware\\Brave-Browser\\Application\\brave.exe';

describe('the browser for the window', () => {
  test('the usual one, when it can show a window of its own', async () => {
    const there = around('win32', [edge, brave], windows);

    assert.equal((await chosenBrowser(there, async () => brave.toUpperCase()))?.program, brave);
    assert.equal((await chosenBrowser(there, async () => 'C:\\Firefox\\firefox.exe'))?.program, edge);
    assert.equal((await chosenBrowser(there, async () => ''))?.program, edge);
  });

  test('none on a computer without such a browser', async () => {
    assert.equal(await chosenBrowser(around('win32', [], windows), async () => ''), undefined);
    assert.equal(await chosenBrowser(around('linux', [], { PATH: '/usr/bin' })), undefined);
  });

  test('it opens the address in a window, in the first profile when there is one', () => {
    const [browser] = browsersOf(around('win32', [], windows));

    assert.deepEqual(commandFor(browser!, address, around('win32', [], windows)), [
      browser!.program,
      [`--app=${address}`],
    ]);
    assert.deepEqual(
      commandFor(
        browser!,
        address,
        around('win32', ['C:\\Local\\Microsoft\\Edge\\User Data\\Default'], windows),
      )[1],
      [`--app=${address}`, '--profile-directory=Default'],
    );
  });

  test('macOS opens the app itself', () => {
    const mac = around('darwin', []);
    const chrome = { program: '/Applications/Google Chrome.app', data: '' };

    assert.ok(browsersOf(mac).some(({ program }) => program === chrome.program));
    assert.deepEqual(commandFor(chrome, address, mac), [
      '/usr/bin/open',
      ['-n', '-a', chrome.program, '--args', `--app=${address}`],
    ]);
  });

  test('otherwise a tab of the usual browser', () => {
    assert.deepEqual(tabCommand(address, around('win32', [])), [
      'rundll32.exe',
      ['url.dll,FileProtocolHandler', address],
    ]);
    assert.deepEqual(tabCommand(address, around('darwin', [])), ['/usr/bin/open', [address]]);
    assert.deepEqual(tabCommand(address, around('linux', [])), ['xdg-open', [address]]);
  });

  test('a tab of the browser of the window, when the usual one can show a window', async () => {
    const profile = 'C:\\Local\\Microsoft\\Edge\\User Data\\Default';
    const there = around('win32', [edge, brave, profile], windows);
    const browser = await browserForTab(there, async () => edge.toUpperCase());

    assert.equal(browser?.program, edge);
    assert.deepEqual(commandFor(browser!, address, there, 'tab'), [
      edge,
      [address, '--profile-directory=Default'],
    ]);
  });

  test('no browser of its own for a tab with Firefox or on Linux', async () => {
    const there = around('win32', [edge], windows);
    const linux = around('linux', ['/usr/bin/chromium'], { PATH: '/usr/bin' });

    assert.equal(await browserForTab(there, async () => 'C:\\Firefox\\firefox.exe'), undefined);
    assert.equal(await browserForTab(there, async () => ''), undefined);
    assert.equal(await browserForTab(linux), undefined);
  });
});

describe('how the page opens', () => {
  const stateIn = (folder: string) => around('linux', [], { XDG_STATE_HOME: folder });

  test('a tab, until a window is chosen', t => {
    const folder = mkdtempSync(join(tmpdir(), 'rereaggie-'));
    const there = stateIn(folder);

    t.after(() => rmSync(folder, { recursive: true, force: true }));
    assert.equal(keptOpening(there), 'tab');
    keepOpening('window', there);
    assert.equal(keptOpening(there), 'window');
    keepOpening('tab', there);
    assert.equal(keptOpening(there), 'tab');
    writeFileSync(join(folder, 'rereaggie', 'opens-in.txt'), 'amber');
    assert.equal(keptOpening(there), 'tab');
  });

  test('a tab where nothing can be written', t => {
    const folder = mkdtempSync(join(tmpdir(), 'rereaggie-'));
    const file = join(folder, 'a-file');

    t.after(() => rmSync(folder, { recursive: true, force: true }));
    writeFileSync(file, '');
    keepOpening('window', stateIn(file));
    assert.equal(keptOpening(stateIn(file)), 'tab');
  });
});
