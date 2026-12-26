import assert from 'node:assert/strict';
import { once } from 'node:events';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { askToLeave } from '../src/desk.ts';
import { inPageScript, lineAddress } from '../src/in-page.ts';
import { linkIn, Links, wayTo } from '../src/links.ts';
import type { Patience } from '../src/open-pages.ts';
import type { PageFiles } from '../src/page-files.ts';
import { play } from '../src/player.ts';
import { get, socketTo } from './help/browser.ts';
import { freePort, standIn, type StandIn } from './help/stand-in.ts';

const page = 'http://localhost:23544/rereaggie/';
const site = 'https://jiggie.fun';
const way = (text: string, server = site) => wayTo(linkIn(text)!, page, server);

describe('which link goes where', () => {
  test('a room of jiggie.fun and the pages that both have go to a window of the program', () => {
    for (const [link, place] of [
      [`${site}/junos-room`, '#/junos-room'],
      ['http://jiggie.fun/junos-room/', '#/junos-room'],
      ['https://www.jiggie.fun/junos-room?key=amber', '#/junos-room'],
      ['HTTPS://JIGGIE.FUN/juno%20amber', '#/juno%20amber'],
      [`${site}/bingo`, '#/bingo'],
      [`${site}/lorecomics/`, '#/lorecomics'],
      [`${site}/rules`, '#/rules'],
      [`${site}/rereaggie/#/junos-room`, '#/junos-room'],
    ])
      assert.deepEqual(way(link!), { window: page + place }, link);
  });

  test('every other address goes to the browser', () => {
    for (const link of [
      `${site}/`,
      `${site}/account`,
      `${site}/assets/pictures/a.png`,
      `${site}/bingo/more`,
      `${site}/rereaggie/`,
      'https://jiggie.fun:8443/junos-room',
      'https://jiggie.fun.elsewhere.test/junos-room',
      'https://elsewhere.test/a?b=1&c=2',
      'http://localhost:3000/rereaggie/',
    ])
      assert.deepEqual(way(link), { browser: new URL(link).href }, link);
  });

  test('beside another server a room of jiggie.fun is elsewhere', () => {
    assert.deepEqual(way(`${site}/junos-room`, 'http://localhost:3000'), {
      browser: `${site}/junos-room`,
    });
  });

  test('a link of the page goes to a window, and nothing else at its address is opened', () => {
    assert.deepEqual(way(`${page}#/bingo`), { window: `${page}#/bingo` });
    assert.equal(way('http://localhost:23544/assets/pictures/a.png'), undefined);
    assert.equal(way('http://localhost:23544/rereaggie/../__program/leave'), undefined);
  });

  test('only a short web address without a name and password is taken', () => {
    for (const text of [
      '',
      'file:///C:/Windows/System32/calc.exe',
      'javascript:alert(1)',
      'ms-settings:display',
      'mailto:juno@example.test',
      'C:\\Windows\\System32\\calc.exe',
      '\\\\elsewhere\\share\\a.exe',
      '//elsewhere.test/a',
      '/rereaggie/',
      'https://juno@elsewhere.test/',
      'https://:amber@elsewhere.test/',
      `https://elsewhere.test/${'a'.repeat(2_000)}`,
    ])
      assert.equal(linkIn(text), undefined, text);

    assert.equal(linkIn(' https://elsewhere.test/a b"c ')?.href, 'https://elsewhere.test/a%20b%22c');
  });

  test('at most five in ten seconds', async t => {
    let now = 1_000;
    const browsed: string[] = [];
    const links = new Links({
      server: site,
      page: () => page,
      open: async () => undefined,
      isAnotherThere: async () => true,
      remember: () => undefined,
      browse: async address => !!browsed.push(address),
    });
    const follow = () => links.follow('https://elsewhere.test/');

    t.mock.method(performance, 'now', () => now);
    assert.equal(await links.follow('file:///a'), 400);
    for (let turn = 0; turn < 5; turn++) assert.equal(await follow(), 204);
    assert.equal(await follow(), 429);
    now += 9_999;
    assert.equal(await follow(), 429);
    now += 1;
    assert.equal(await follow(), 204);
    assert.equal(browsed.length, 6);
  });
});

describe('the program asked to open a link', () => {
  const files: PageFiles = async name => (name === 'index.html' ? Buffer.from('<head></head>') : undefined);
  let port: number;
  let server: StandIn;
  let opened: string[];
  let openedAs: unknown[];
  let remembered: string[];
  let browsed: string[];
  let canBrowse: boolean;
  let comes: boolean;
  let patience: Patience;
  const ask = (body: string, changes: Record<string, string | undefined> = {}, method = 'POST') =>
    get(port, '/__program/open', {
      method,
      body,
      headers: { origin: `http://localhost:${port}`, 'x-rereaggie': '1', ...changes },
    });

  beforeEach(async () => {
    port = await freePort();
    server = await standIn();
    opened = [];
    openedAs = [];
    remembered = [];
    browsed = [];
    canBrowse = true;
    comes = true;
    patience = { first: 60_000, after: 60_000, empty: 60_000 };
    await play({
      server: server.line,
      page: files,
      port,
      folder: '/rereaggie/',
      version: '1.2.0',
      releases: '',
      open: async (address, as) => {
        opened.push(address);
        openedAs.push(as);
        if (!comes) return;
        await get(port, '/rereaggie/');
        await once(socketTo(port, lineAddress).socket, 'open');
      },
      remember: as => void remembered.push(as),
      browse: async address => {
        browsed.push(address);

        return canBrowse;
      },
      end: () => undefined,
      patience,
    });
    opened.length = 0;
    openedAs.length = 0;
  });
  afterEach(async () => {
    await askToLeave(port);
    await server.close();
  });

  test('its own page gets a link opened in the browser or in a window', async () => {
    assert.equal((await ask('https://elsewhere.test/a b')).status, 204);
    assert.equal((await ask(`http://localhost:${port}/rereaggie/#/rules`)).status, 204);
    assert.deepEqual(browsed, ['https://elsewhere.test/a%20b']);
    assert.deepEqual(opened, [`http://localhost:${port}/rereaggie/#/rules`]);
    assert.deepEqual(server.seen, []);
  });

  test('a room is opened as a tab for a tab, and as a window for a window', async () => {
    const room = `http://localhost:${port}/rereaggie/#/junos-room`;

    assert.equal((await ask(room)).status, 204);
    assert.equal((await ask(room, { 'x-rereaggie-as': 'tab' })).status, 204);
    assert.equal((await ask(room, { 'x-rereaggie-as': 'amber' })).status, 204);
    assert.deepEqual(openedAs, ['window', 'tab', 'window']);
    assert.deepEqual(remembered, []);
  });

  const show = (body: string, as = 'tab', changes: Record<string, string | undefined> = {}) =>
    get(port, '/__program/shown', {
      method: 'POST',
      body,
      headers: {
        origin: `http://localhost:${port}`,
        'x-rereaggie': '1',
        'x-rereaggie-as': as,
        ...changes,
      },
    });

  test('its own page is remembered and opened the way it asks', async () => {
    const at = `http://localhost:${port}/rereaggie/#/junos-room`;

    assert.equal((await show(at)).status, 204);
    assert.equal((await show(at, 'window')).status, 204);
    assert.deepEqual(remembered, ['tab', 'window']);
    assert.deepEqual(openedAs, ['tab', 'window']);
    assert.deepEqual(opened, [at, at]);
  });

  test('while the other one is not there, the page stays where it is', async () => {
    comes = false;
    patience.empty = 50;
    assert.equal((await show(`http://localhost:${port}/rereaggie/`)).status, 504);
    assert.deepEqual([openedAs, remembered], [['tab'], []]);
  });

  test('nothing is remembered or opened that should not be', async () => {
    const at = `http://localhost:${port}/rereaggie/`;

    for (const changes of [{ origin: 'https://elsewhere.test' }, { 'x-rereaggie': undefined }])
      assert.equal((await show(at, 'tab', changes)).status, 403, JSON.stringify(changes));

    for (const other of [
      'https://elsewhere.test/rereaggie/',
      'https://jiggie.fun/junos-room',
      `http://localhost:${port}/`,
      'file:///C:/a.exe',
    ])
      assert.equal((await show(other)).status, 400, other);

    assert.equal((await show(at, 'amber')).status, 400);
    assert.deepEqual([remembered, opened, browsed], [[], [], []]);
  });

  test('what it can not open is said', async () => {
    assert.equal((await ask('file:///C:/a.exe')).status, 400);
    assert.equal((await ask('a'.repeat(3_000))).status, 400);
    canBrowse = false;
    assert.equal((await ask('https://elsewhere.test/')).status, 500);
  });

  test('nobody but its own page is heard', async () => {
    const link = 'https://elsewhere.test/';

    for (const changes of [
      { origin: 'https://elsewhere.test' },
      { origin: 'null' },
      { origin: undefined },
      { 'x-rereaggie': undefined },
    ])
      assert.equal((await ask(link, changes)).status, 403, JSON.stringify(changes));

    assert.equal((await ask('', { origin: 'null' }, 'OPTIONS')).status, 403);
    assert.equal((await ask(link, { host: 'elsewhere.test' })).status, 421);
    assert.equal((await ask('', {}, 'GET')).status, 404);
    assert.deepEqual([opened, browsed], [[], []]);
  });
});

test('the page asks the program for the links that leave it, and for no others', async () => {
  const listeners: Record<string, (event: object) => void> = {};
  const asked: unknown[] = [];
  const own: string[] = [];
  let status = 204;
  const stand = {
    document: {
      addEventListener: (name: string, act: (event: object) => void) => (listeners[name] = act),
      querySelector: () => null,
    },
    matchMedia: () => ({ matches: false }),
    window: { open: (address: string) => void own.push(address) },
    location: { host: 'localhost:23544' },
    WebSocket: class {},
    fetch: async (address: string, as: object) => {
      asked.push([address, as]);

      return { ok: status < 300, status };
    },
  };

  new Function(...Object.keys(stand), inPageScript({}))(...Object.values(stand));

  const click = async (link: { href: string; target?: string }, changes = {}, name = 'click') => {
    let isKept = false;

    listeners[name]!({
      button: 0,
      defaultPrevented: false,
      target: { closest: () => ({ target: '', protocol: new URL(link.href).protocol, ...link }) },
      preventDefault: () => (isKept = true),
      ...changes,
    });
    await pause(0);

    return isKept;
  };
  const href = 'https://elsewhere.test/';
  const tab = { href, target: '_blank' };

  assert.ok(await click(tab));
  assert.deepEqual(asked, [
    ['/__program/open', { method: 'POST', headers: { 'x-rereaggie': '1' }, body: href }],
  ]);

  for (const key of ['ctrlKey', 'shiftKey', 'metaKey'])
    assert.ok(await click({ href }, { [key]: true }), key);
  assert.ok(await click({ href }, { button: 1 }, 'auxclick'));
  assert.equal(asked.length, 5);

  assert.ok(!(await click({ href })));
  assert.ok(!(await click(tab, { button: 2 }, 'auxclick')));
  assert.ok(!(await click(tab, { defaultPrevented: true })));
  for (const other of ['mailto:juno@example.test', 'tel:123', 'blob:http://localhost/a'])
    assert.ok(!(await click({ href: other, target: '_blank' })), other);
  assert.equal(asked.length, 5);
  assert.deepEqual(own, []);

  status = 429;
  await click(tab);
  assert.deepEqual(own, []);
  status = 400;
  await click(tab);
  assert.deepEqual(own, [href]);
});
