import assert from 'node:assert/strict';
import { type AddressInfo, connect, createServer, type Socket } from 'node:net';
import { networkInterfaces } from 'node:os';
import { after, before, beforeEach, describe, test, type TestContext } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { directLineTo } from '../src/address.ts';
import { Gateway } from '../src/gateway.ts';
import type { PageFiles } from '../src/page-files.ts';
import { ServerLine } from '../src/server-line.ts';
import { get, knock, socketTo, visit } from './help/browser.ts';
import { freePort, standIn, type StandIn } from './help/stand-in.ts';
import { until } from './help/until.ts';

const pages: Record<string, string> = {
  'index.html': '<head></head>the page',
  'chunk-2RASMf7A.js': 'code',
  'assets/girl.webp': 'picture',
};
const page: PageFiles = async name => (name in pages ? Buffer.from(pages[name]!) : undefined);

for (const isElsewhere of [true, false])
  describe(isElsewhere ? 'the rooms of a site elsewhere' : 'the rooms of a server on this computer', () => {
    let server: StandIn;
    let gateway: Gateway;
    let port: number;

    before(async () => {
      server = await standIn({ isElsewhere });
      port = await freePort();
      gateway = new Gateway({ port, folder: '/rereaggie/', server: server.line, page });
      await gateway.listen();
    });
    after(async () => {
      gateway.close();
      await server.close();
    });
    beforeEach(() => {
      server.seen.length = 0;
      server.refusesWith = 0;
    });

    test('the page is in its folder, and nothing of that reaches the server', async () => {
      const index = await get(port, '/rereaggie/', { headers: visit });

      assert.equal(index.status, 200);
      assert.equal(index.body, pages['index.html']);
      assert.equal(index.headers['content-type'], 'text/html; charset=utf-8');
      assert.equal((await get(port, '/rereaggie/assets/girl.webp')).headers['content-type'], 'image/webp');
      assert.equal((await get(port, '/rereaggie')).headers.location, '/rereaggie/');
      assert.equal((await get(port, '/rereaggie/gone.js')).status, 404);
      assert.deepEqual(server.seen, []);
    });

    test('a file that is named by its content is kept, any other is asked for again', async () => {
      const code = await get(port, '/rereaggie/chunk-2RASMf7A.js');
      const index = await get(port, '/rereaggie/');

      assert.match(code.headers['cache-control']!, /immutable/);
      assert.equal(index.headers['cache-control'], 'no-cache');
      assert.equal(
        (await get(port, '/rereaggie/', { headers: { 'if-none-match': index.headers.etag! } })).status,
        304,
      );
    });

    test('what the page asks reaches the server as the browser sent it, but for the host', async () => {
      const answer = await get(port, '/api/intent?sd', {
        method: 'POST',
        body: 'a picture',
        headers: {
          origin: `http://localhost:${port}`,
          'user-agent': 'a browser',
          'content-type': 'text/plain',
        },
      });
      const [asked] = server.seen;

      assert.equal(answer.status, 200);
      assert.equal(answer.headers['x-theirs'], 'kept');
      assert.deepEqual([asked!.method, asked!.url, asked!.body], ['POST', '/api/intent?sd', 'a picture']);
      assert.equal(asked!.headers.origin, `http://localhost:${port}`);
      assert.equal(asked!.headers['user-agent'], 'a browser');
      assert.equal(asked!.headers.host, server.line.url.host);
    });

    test('nothing in a request is made up, but for the network that a server on this computer misses', async () => {
      const sent = ['host', 'sec-fetch-site', 'sec-fetch-mode', 'connection'];

      await get(port, '/stats');
      assert.deepEqual(
        Object.keys(server.seen[0]!.headers).filter(name => !sent.includes(name)),
        isElsewhere ? [] : ['x-asnum'],
      );
    });

    test('another site in the same browser gets nothing passed on', async () => {
      for (const headers of [
        { 'sec-fetch-site': 'cross-site' },
        { 'sec-fetch-site': 'same-site' },
        { 'sec-fetch-site': undefined, origin: 'https://elsewhere.test' },
        { 'sec-fetch-site': undefined, referer: `http://localhost:${port}0/` },
      ])
        assert.equal((await get(port, '/api/search', { headers })).status, 403);

      assert.deepEqual(server.seen, []);
    });

    test('a browser that never says where a request comes from is known by its origin or page', async () => {
      const own = `http://localhost:${port}`;

      for (const headers of [{ origin: own }, { referer: `${own}/rereaggie/` }])
        assert.equal(
          (await get(port, '/stats', { headers: { ...headers, 'sec-fetch-site': undefined } })).status,
          200,
        );
    });

    test('a name that only leads to this computer is not its own', async () => {
      assert.equal((await get(port, '/rereaggie/', { headers: { host: 'elsewhere.test' } })).status, 421);
      assert.equal((await get(port, '/stats', { headers: { host: `elsewhere.test:${port}` } })).status, 421);
      assert.deepEqual(server.seen, []);
    });

    test('the number of this computer leads to its name, because accounts are kept by address', async () => {
      const answer = await get(port, '/rereaggie/', { headers: { ...visit, host: `127.0.0.1:${port}` } });

      assert.equal(answer.headers.location, `http://localhost:${port}/rereaggie/`);
    });

    test('no way out of the folder of the page', async () => {
      for (const path of [
        '/rereaggie/../package.json',
        '/rereaggie/%2e%2e/package.json',
        '/rereaggie/..%5cpackage.json',
        '/rereaggie/C:%5cx',
      ])
        assert.equal((await get(port, path)).status, 404);

      assert.equal((await get(port, '/%')).status, 400);
      assert.equal((await get(port, 'http://elsewhere.test/rereaggie/')).status, 400);
      assert.deepEqual(server.seen, []);
    });

    test('only this computer reaches it', async () => {
      const outside = Object.values(networkInterfaces())
        .flatMap(addresses => addresses ?? [])
        .filter(({ internal, family }) => !internal && family === 'IPv4');

      for (const { address } of outside)
        assert.equal(
          await new Promise(done => {
            const socket = connect({ port, host: address, timeout: 300 }, () => done('open'));

            socket.on('error', () => done('shut'));
            socket.on('timeout', () => done('shut'));
          }),
          'shut',
        );
    });

    test('messages go both ways through a socket', async () => {
      const line = socketTo(port, '/ws');

      assert.equal(await line.next(), 'welcome');
      line.socket.send('hello');
      assert.match(await line.next(), /^got \d+$/);
      line.socket.close();
      await line.closed;
      assert.equal(server.seen[0]!.url, '/ws');
      assert.equal(server.seen[0]!.headers.host, server.line.url.host);
    });

    test('a socket is for the own page only', async () => {
      const host = `localhost:${port}`;

      for (const headers of [
        { host, origin: 'https://elsewhere.test' },
        { host, origin: 'http://localhost:1' },
        { host },
        { host: 'elsewhere.test', origin: `http://${host}` },
      ])
        assert.equal(await knock(port, '/ws', headers as Record<string, string>), '');

      assert.deepEqual(server.seen, []);
    });

    test('a refused socket tells the page with what status', async () => {
      server.refusesWith = 429;
      assert.deepEqual(await socketTo(port, '/ws').closed, { code: 4403, reason: '429' });
    });

    test('when the page leaves, the server hears it, and the other way round', async () => {
      const leaving = socketTo(port, '/ws');

      await leaving.next();

      const theirs = [...server.sockets].at(-1);

      leaving.socket.close();
      await leaving.closed;
      await until(() => !server.sockets.has(theirs!));

      const left = socketTo(port, '/ws');

      await left.next();
      for (const socket of server.sockets) socket.destroy();
      assert.equal((await left.closed).code, 1006);
    });

    if (isElsewhere) {
      test('cookies stay behind, both ways', async () => {
        const answer = await get(port, '/stats', { headers: { cookie: 'other-program=secret' } });
        const said = await knock(port, '/ws', {
          host: `localhost:${port}`,
          origin: `http://localhost:${port}`,
          cookie: 'other-program=secret',
        });

        assert.match(said, /^HTTP\/1\.1 101 /);
        assert.doesNotMatch(said, /set-cookie/i);
        assert.equal(answer.headers['set-cookie'], undefined);
        for (const { headers } of server.seen) assert.equal(headers.cookie, undefined);
      });

      test('what the site sends may run nothing, and changes nothing for other programs', async () => {
        const { headers } = await get(port, '/assets/pictures/a.svg');

        assert.equal(headers['content-security-policy'], "sandbox; default-src 'none'");
        assert.equal(headers['x-content-type-options'], 'nosniff');
        assert.equal(headers['strict-transport-security'], undefined);
        assert.equal(headers['alt-svc'], undefined);
      });

      test('an address typed by hand leads to the page, and never to the site', async () => {
        for (const path of ['/', '/ack', '/some-room'])
          assert.equal((await get(port, path, { headers: visit })).headers.location, '/rereaggie/');

        assert.equal((await get(port, '/ack', { headers: { 'sec-fetch-site': undefined } })).status, 403);
        assert.equal((await get(port, '/favicon.ico')).status, 404);
        assert.deepEqual(server.seen, []);
      });
    } else
      test("the server's own page is beside it, whole", async () => {
        const answer = await get(port, '/', { headers: { ...visit, cookie: 'own=1' } });

        assert.match(answer.body, /answer to GET \//);
        assert.equal(answer.headers['content-security-policy'], 'default-src *');
        assert.deepEqual(answer.headers['set-cookie'], ['theirs=1; Path=/', 'more=2']);
        assert.equal(server.seen[0]!.headers.cookie, 'own=1');
      });
  });

describe('a server that is away', () => {
  test('the page hears it at once, and gets its answer when the server is back', async () => {
    const [port, away] = [await freePort(), await freePort()];
    const server = new ServerLine({ url: new URL(`http://localhost:${away}`) });
    const gateway = new Gateway({ port, folder: '/rereaggie/', server, page });

    await gateway.listen();
    await assert.rejects(get(port, '/stats'), { code: 'ECONNRESET' });
    assert.equal((await socketTo(port, '/ws').closed).code, 1006);
    assert.equal((await get(port, '/rereaggie/')).status, 200);

    const back = await standIn({ port: away });

    assert.equal((await get(port, '/stats')).status, 200);
    gateway.close();
    await back.close();
  });

  test('a connection that the server closed meanwhile is made anew without the page noticing', async () => {
    const port = await freePort();
    const server = await standIn();
    const gateway = new Gateway({ port, folder: '/rereaggie/', server: server.line, page });

    await gateway.listen();
    for (let turn = 0; turn < 20; turn++) {
      assert.equal((await get(port, '/stats')).status, 200);
      for (const socket of server.sockets) socket.destroy();
    }
    gateway.close();
    await server.close();
  });

  test('after another network, or sleep, every connection is let go', async () => {
    const port = await freePort();
    const server = await standIn({ isElsewhere: true });
    const gateway = new Gateway({ port, folder: '/rereaggie/', server: server.line, page });

    await gateway.listen();

    const line = socketTo(port, '/ws');
    const hangs = assert.rejects(get(port, '/never'), { code: 'ECONNRESET' });

    await line.next();
    await until(() => server.seen.some(({ url }) => url === '/never'));
    server.line.drop();
    assert.equal((await line.closed).code, 1006);
    await hangs;
    assert.equal((await get(port, '/stats')).status, 200);
    gateway.close();
    await server.close();
  });
});

describe('the direct line', () => {
  async function through(context: TestContext, directPort: number) {
    const [port, site] = [await freePort(), await standIn({ isElsewhere: true })];
    const server = new ServerLine({
      url: new URL('https://rooms.test'),
      at: { host: '127.0.0.1', port: site.port },
      direct: { url: new URL('https://ws.rooms.test'), at: { host: '127.0.0.1', port: directPort } },
    });
    const gateway = new Gateway({ port, folder: '/rereaggie/', server, page });

    context.after(async () => {
      gateway.close();
      server.drop();
      await site.close();
    });
    await gateway.listen();

    return { port, site, server };
  }

  async function directStandIn(context: TestContext, port = 0) {
    const direct = await standIn({ isElsewhere: true, name: 'ws.rooms.test', port });

    context.after(() => direct.close());

    return direct;
  }

  async function welcomed(port: number) {
    const line = socketTo(port, '/ws');

    assert.equal(await line.next(), 'welcome');
    line.socket.close();
    await line.closed;
  }

  async function silent(context: TestContext) {
    const sockets: Socket[] = [];
    const server = createServer(socket => {
      sockets.push(socket);
      socket.on('error', () => socket.destroy());
    });

    await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
    context.after(() => {
      server.close();
      for (const socket of sockets) socket.destroy();
    });

    return { port: (server.address() as AddressInfo).port, sockets };
  }

  test('jiggie.fun alone has one', () => {
    assert.equal(directLineTo(new URL('https://jiggie.fun'))?.origin, 'https://ws.jiggie.fun');

    for (const other of [
      'http://jiggie.fun',
      'https://jiggie.fun:8443',
      'https://ws.jiggie.fun',
      'https://rooms.test',
      'http://localhost:5080',
    ])
      assert.equal(directLineTo(new URL(other)), undefined);
  });

  test('a socket takes it first, and nothing else does', async context => {
    const direct = await directStandIn(context);
    const { port, site } = await through(context, direct.port);

    await welcomed(port);
    assert.equal((await get(port, '/stats')).status, 200);
    assert.deepEqual(
      direct.seen.map(({ method, headers }) => [method, headers.host, headers.origin]),
      [['WS', 'ws.rooms.test', `http://localhost:${port}`]],
    );
    assert.deepEqual(
      site.seen.map(({ method, headers }) => [method, headers.host]),
      [['GET', 'rooms.test']],
    );
  });

  test('refused, it is left out until the line is dropped', async context => {
    const away = await freePort();
    const { port, site, server } = await through(context, away);

    await welcomed(port);

    const direct = await directStandIn(context, away);

    await welcomed(port);
    assert.equal(direct.seen.length, 0);
    assert.deepEqual(
      site.seen.map(({ headers }) => headers.host),
      ['rooms.test', 'rooms.test'],
    );

    server.drop();
    await welcomed(port);
    assert.equal(direct.seen.length, 1);
    assert.equal(site.seen.length, 2);
  });

  test('silent, it is given up in time for the page, and not waited for again', async context => {
    const mute = await silent(context);
    const { port, site } = await through(context, mute.port);
    const from = Date.now();

    await welcomed(port);

    const waited = Date.now() - from;

    assert.ok(waited >= 2_900 && waited < 6_000, `${waited} ms`);
    await welcomed(port);
    assert.equal(mute.sockets.length, 1);
    assert.equal(site.seen.length, 2);
  });

  test('with a certificate for another name it gets nothing', async context => {
    const wrong = await standIn({ isElsewhere: true });

    context.after(() => wrong.close());

    const { port, site } = await through(context, wrong.port);

    await welcomed(port);
    assert.equal(wrong.seen.length, 0);
    assert.equal(site.seen.length, 1);
  });

  test('closed before it answered, the same socket goes the ordinary way', async context => {
    const mute = await silent(context);
    const { port, site } = await through(context, mute.port);
    const line = socketTo(port, '/ws');

    while (!mute.sockets.length) await pause(10);
    mute.sockets[0]!.end();
    assert.equal(await line.next(), 'welcome');
    line.socket.close();
    await line.closed;
    assert.equal(site.seen.length, 1);
  });

  test('its refusal is the answer, and the ordinary way is not tried', async context => {
    const direct = await directStandIn(context);
    const { port, site } = await through(context, direct.port);

    direct.refusesWith = 403;
    for (let turn = 0; turn < 2; turn++)
      assert.deepEqual(await socketTo(port, '/ws').closed, { code: 4403, reason: '403' });

    assert.equal(direct.seen.length, 2);
    assert.deepEqual(site.seen, []);
  });

  test('where it has no rooms, the ordinary way is taken', async context => {
    const direct = await directStandIn(context);
    const { port, site } = await through(context, direct.port);

    direct.refusesWith = 404;
    for (let turn = 0; turn < 2; turn++) await welcomed(port);

    assert.equal(direct.seen.length, 1);
    assert.equal(site.seen.length, 2);
  });

  test('once it has answered it stays open', async context => {
    const direct = await directStandIn(context);
    const { port } = await through(context, direct.port);
    const line = socketTo(port, '/ws');

    assert.equal(await line.next(), 'welcome');
    await pause(3_300);
    assert.equal(line.socket.readyState, WebSocket.OPEN);
    line.socket.close();
    await line.closed;
  });

  test('a line dropped while it is being tried is tried again', async context => {
    const mute = await silent(context);
    const { port, site, server } = await through(context, mute.port);
    const line = socketTo(port, '/ws');

    while (!mute.sockets.length) await pause(10);
    server.drop();
    assert.equal((await line.closed).code, 1006);

    const next = socketTo(port, '/ws');

    while (mute.sockets.length < 2) await pause(10);
    server.drop();
    await next.closed;
    assert.deepEqual(site.seen, []);
  });
});

test('a page that is built at every change comes from there, with its own socket', async () => {
  const port = await freePort();
  const [rooms, builder] = [await standIn(), await standIn()];
  const gateway = new Gateway({ port, folder: '/rereaggie/', server: rooms.line, page: builder.line });

  await gateway.listen();
  await get(port, '/rereaggie/main.js');
  await get(port, '/stats');

  const line = socketTo(port, '/rereaggie/?token=1');

  await line.next();
  line.socket.close();
  await line.closed;
  assert.deepEqual(
    builder.seen.map(({ url }) => url),
    ['/rereaggie/main.js', '/rereaggie/?token=1'],
  );
  assert.deepEqual(
    rooms.seen.map(({ url }) => url),
    ['/stats'],
  );
  gateway.close();
  await Promise.all([rooms.close(), builder.close()]);
});
