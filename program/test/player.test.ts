import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { askToLeave, runningAt } from '../src/desk.ts';
import { isNewer } from '../src/news.ts';
import { noticePage } from '../src/notice.ts';
import { OpenPages } from '../src/open-pages.ts';
import type { PageFiles } from '../src/page-files.ts';
import { play, type PlayerParts } from '../src/player.ts';
import { get, knock, socketTo } from './help/browser.ts';
import { freePort, standIn, type StandIn } from './help/stand-in.ts';
import { until } from './help/until.ts';

const page: PageFiles = async name =>
  name === 'index.html' ? Buffer.from('<head></head>the page') : undefined;

describe('the program for players', () => {
  let port: number;
  let server: StandIn;
  let opened: string[];
  let endings: string[];

  const parts = (name: string, changes: Partial<PlayerParts> = {}): PlayerParts => ({
    server: server.line,
    page,
    port,
    folder: '/rereaggie/',
    version: '1.2.0',
    releases: '',
    open: async address => void opened.push(address),
    remember: () => undefined,
    browse: async () => true,
    end: () => endings.push(name),
    patience: { first: 60_000, after: 60_000, empty: 60_000 },
    ...changes,
  });

  beforeEach(async () => {
    port = await freePort();
    server = await standIn();
    opened = [];
    endings = [];
  });
  afterEach(async () => {
    await askToLeave(port);
    await server.close();
  });

  test('a start opens the page, dressed for the program, and asks the server nothing', async () => {
    await play(parts('first'));
    assert.deepEqual(opened, [`http://localhost:${port}/rereaggie/`]);
    assert.match(
      (await get(port, '/rereaggie/')).body,
      /<script defer src="\/__program\/page\.js"><\/script><\/head>/,
    );
    assert.match((await get(port, '/__program/page.js')).body, /new WebSocket/);
    assert.deepEqual(server.seen, []);
  });

  test('the page is told whose rooms it shows: always those of the server that is really asked', async () => {
    const far = await standIn({ isElsewhere: true });
    const named = async () =>
      /<meta name="reaggie-site" content="([^"]*)">/.exec((await get(port, '/rereaggie/')).body)?.[1];

    try {
      await play(parts('near'));
      assert.equal(await named(), `http://localhost:${server.port}`);
      await askToLeave(port);
      await until(() => endings.length === 1);
      await play(parts('far', { server: far.line }));
      assert.equal(await named(), far.line.url.origin);
    } finally {
      await far.close();
    }
  });

  test('a second start opens the window again and stays out of the way', async () => {
    await play(parts('first'));
    await play(parts('second'));
    await play(parts('older', { version: '1.1.9' }));
    assert.deepEqual(opened, Array(3).fill(`http://localhost:${port}/rereaggie/`));
    assert.deepEqual(endings, []);
    assert.equal((await runningAt(port))?.version, '1.2.0');
  });

  test('every start leaves it to what is remembered how the page opens', async () => {
    const ways: unknown[][] = [];
    const open = async (...given: unknown[]) => void ways.push(given);

    await play(parts('first', { open }));
    await play(parts('second', { open }));
    assert.deepEqual(ways, Array(2).fill([`http://localhost:${port}/rereaggie/`]));
  });

  test('the page is not offered for installing', async () => {
    const icon = '<link rel="icon" href="a.png">';
    const manifest = '<link rel="manifest" href="manifest.webmanifest">';

    await play(parts('first', { page: async () => Buffer.from(`<head>${icon}${manifest}</head>`) }));

    const { body } = await get(port, '/rereaggie/');

    assert.ok(body.includes(icon));
    assert.ok(!body.includes('manifest'));
  });

  test('two starts at the same moment make one program', async () => {
    await Promise.all([play(parts('one')), play(parts('other'))]);
    assert.deepEqual(opened, Array(2).fill(`http://localhost:${port}/rereaggie/`));
    assert.deepEqual(endings, []);
  });

  test('a newer version takes the place of the one that runs', async () => {
    await play(parts('first'));
    await play(parts('newer', { version: '1.10.0' }));
    assert.deepEqual(endings, ['first']);
    assert.equal((await runningAt(port))?.version, '1.10.0');
    assert.equal((await get(port, '/rereaggie/')).status, 200);
  });

  test('it ends after the last window is closed', async () => {
    await play(parts('first', { patience: { first: 60_000, after: 50, empty: 60_000 } }));

    const line = socketTo(port, '/__program/line');

    await until(() => line.socket.readyState === 1);
    line.socket.close();
    await until(() => endings.length === 1);
    assert.equal(await runningAt(port), undefined);
  });

  test('a window that stays empty is opened once more', async () => {
    await play(parts('first', { patience: { first: 60_000, after: 60_000, empty: 100 } }));
    await until(() => opened.length === 2);
    assert.equal(opened[1], opened[0]);
    await pause(300);
    assert.equal(opened.length, 2);
  });

  test('a window that asked for its page is not opened again', async () => {
    const open = async (address: string) => {
      opened.push(address);
      await get(port, '/rereaggie/');
    };

    await play(parts('first', { open, patience: { first: 60_000, after: 60_000, empty: 50 } }));
    await pause(300);
    assert.equal(opened.length, 1);
  });

  test('a second start lets it wait for the window that comes', async t => {
    const expected = t.mock.method(OpenPages.prototype, 'expect');

    await play(parts('first'));
    assert.equal(expected.mock.callCount(), 0);
    await play(parts('second'));
    assert.equal(expected.mock.callCount(), 1);
  });

  test('it ends when no window ever came', async () => {
    await play(parts('first', { patience: { first: 200, after: 60_000, empty: 60_000 } }));
    await until(() => endings.length === 1);
  });

  test('a taken address is said in a page of its own, which goes on once the address is free', async () => {
    const other = createServer((_, response) => response.end('another program'));

    await new Promise<void>(done => other.listen(port, '127.0.0.1', done));

    const start = play(parts('first'));

    await until(() => opened.length === 1);

    const { port: noticed } = new URL(opened[0]!);
    const notice = await get(Number(noticed), '/', { headers: { 'accept-language': 'xx, nl-NL;q=0.8' } });

    assert.notEqual(Number(noticed), port);
    assert.match(notice.body, /<html lang="nl">/);
    assert.ok(notice.body.includes(`http://localhost:${port}/rereaggie/`));
    assert.equal((await get(Number(noticed), '/', { headers: { host: 'elsewhere.test' } })).status, 421);

    const line = socketTo(Number(noticed), '/__program/line');

    await until(() => line.socket.readyState === 1);
    other.closeAllConnections();
    await new Promise(done => other.close(done));
    assert.deepEqual(JSON.parse(await line.next()), { go: `http://localhost:${port}/rereaggie/` });
    await start;
    assert.equal((await get(port, '/rereaggie/')).status, 200);
    assert.deepEqual(endings, []);
    line.socket.close();
  });

  test('beside a program with another server nothing is mixed', async () => {
    const theirs = await standIn();

    await play(parts('first'));
    void play(parts('second', { server: theirs.line }));
    await until(() => opened.length === 2);
    assert.notEqual(new URL(opened[1]!).port, String(port));
    assert.equal((await runningAt(port))?.server, server.line.url.origin);
    await askToLeave(port);
    await until(() => endings.length === 1);
    await until(async () => (await runningAt(port))?.server === theirs.line.url.origin);
    await theirs.close();
  });

  test('no page in the browser can greet the program or send it away', async () => {
    await play(parts('first'));

    const origin = `http://localhost:${port}`;

    for (const headers of [{}, { origin, 'x-rereaggie': '1' }])
      for (const path of ['/__program/hello', '/__program/leave'])
        assert.equal((await get(port, path, { method: 'POST', headers })).status, 403);

    assert.equal(
      await knock(port, '/__program/line', { host: `localhost:${port}`, origin: 'https://elsewhere.test' }),
      '',
    );
    assert.deepEqual(endings, []);
  });

  test('a newer version is told to every page, also one that opens later', async () => {
    const releases = createServer((request, response) => {
      const { port: at } = releases.address() as { port: number };

      asked.push(request.url ?? '');
      response.writeHead(302, { location: `http://localhost:${at}/project/releases/tag/v1.3` }).end();
    });
    const asked: string[] = [];

    await new Promise<void>(done => releases.listen(0, '127.0.0.1', done));

    const { port: at } = releases.address() as { port: number };

    await play(parts('first', { releases: `http://localhost:${at}/project/releases` }));
    await until(() => asked.length === 1);
    await pause(100);

    const line = socketTo(port, '/__program/line');

    assert.deepEqual(JSON.parse(await line.next()), {
      news: { version: '1.3', address: `http://localhost:${at}/project/releases/tag/v1.3` },
    });
    assert.deepEqual(asked, ['/project/releases/latest']);
    line.socket.close();
    releases.close();
  });
});

test('versions are compared as numbers', () => {
  assert.ok(isNewer('1.10', '1.9.3'));
  assert.ok(isNewer('2', '1.9'));
  assert.ok(!isNewer('1.2', '1.2.0'));
  assert.ok(!isNewer('1.2.0', '1.10'));
});

test('the notice speaks English to who asks for nothing it knows', () => {
  assert.match(noticePage('address', 'xx'), /<html lang="en">/);
  assert.match(noticePage('address'), /<html lang="en">/);
});
