import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { isOf, placeOf } from '../addon/room.ts';
import { addonFiles, indexFor } from '../build/addon.ts';

const site = 'https://jiggie.fun';

test('the button leads to the room one is in, and otherwise to the list', () => {
  assert.equal(placeOf(`${site}/junos-room`, site), '#/junos-room');
  assert.equal(placeOf(`${site}/juno%20%26%20amber?x=1`, site), '#/juno%20%26%20amber');
  assert.equal(placeOf(`${site}/rules`, site), '#/rules');
  assert.equal(placeOf(`${site}/rereaggie/#/junos-room`, site), '#/junos-room');

  for (const path of [
    '/',
    '/rereaggie/',
    '/account',
    '/bingo',
    '/offline/junos-room',
    '/assets/pictures/a.png',
  ])
    assert.equal(placeOf(site + path, site), '');

  assert.equal(placeOf('https://elsewhere.test/junos-room', site), '');
  assert.equal(placeOf(undefined, site), '');
});

test('only a tab of the site itself is taken over', () => {
  assert.ok(isOf(`${site}/junos-room`, site));
  assert.ok(!isOf('https://jiggie.fun.elsewhere.test/junos-room', site));
  assert.ok(!isOf(undefined, site));
});

const policy = (...parts: string[]) =>
  `<meta http-equiv="Content-Security-Policy" content="${parts.join('; ')}">`;
const usual = [
  "default-src 'none'",
  "img-src 'self' blob:",
  "media-src 'self' blob:",
  "connect-src 'self' blob:",
];
const page = (body = '', parts = usual) =>
  Buffer.from(`<html><head><base href="./" />${policy(...parts)}</head>${body}</html>`);

test('the page in the add-on knows where the rooms are and may reach them', () => {
  assert.equal(
    indexFor(page('<script src="main.js" type="module"></script>'), site).toString(),
    `<html><head><meta name="reaggie-origin" content="${site}"><base href="index.html" />${policy(
      "default-src 'none'",
      `img-src 'self' ${site} blob:`,
      `media-src 'self' ${site} blob:`,
      `connect-src 'self' ${site} wss://jiggie.fun blob:`,
    )}</head><script src="main.js" type="module"></script></html>`,
  );
  assert.match(
    indexFor(page(), 'http://localhost:3000').toString(),
    /connect-src 'self' http:\/\/localhost:3000 ws:\/\/localhost:3000 /,
  );
});

test('the page in the add-on is not one to install', () => {
  const link = '\n    <link rel="manifest" href="manifest.json" />';

  assert.deepEqual(indexFor(page(link), site), indexFor(page(), site));
});

test('a page that an add-on may not show is refused', () => {
  assert.throws(() => indexFor(page('<script>other()</script>'), site), /script of its own/);
  assert.throws(() => indexFor(page('<img onload="other()">'), site), /script of its own/);
  assert.throws(() => indexFor(Buffer.from('<html><head></head></html>'), site), /must hold/);

  for (const missing of usual.slice(1))
    assert.throws(
      () =>
        indexFor(
          page(
            '',
            usual.filter(part => part !== missing),
          ),
          site,
        ),
      /must hold/,
    );
});

test('the add-on may do no more than reach the site of the rooms', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'rereaggie-test-'));

  try {
    await writeFile(join(folder, 'index.html'), page());

    const files = await addonFiles(folder, site, '1.2.3');
    const manifest = JSON.parse(
      files.find(({ name }) => name === 'manifest.json')!.bytes.toString(),
    ) as Record<string, unknown>;

    assert.equal(manifest['version'], '1.2.3');
    assert.deepEqual(manifest['host_permissions'], ['https://jiggie.fun/*']);
    assert.deepEqual(manifest['permissions'], ['declarativeNetRequestWithHostAccess']);
    assert.ok(files.some(({ name }) => name === 'rereaggie/index.html'));
    assert.ok(!/^import /m.test(files.find(({ name }) => name === 'button.js')!.bytes.toString()));
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
