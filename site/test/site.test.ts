import assert from 'node:assert/strict';
import { type ChildProcess, execFile, spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { promisify } from 'node:util';
import { zipOf } from '../../program/build/zip.ts';

const run = promisify(execFile);
const port = 23547;
const site = `http://localhost:${port}`;
let work: string;
let made: string;
let theirs: Server;
let shown: ChildProcess;

before(async () => {
  work = await mkdtemp(join(tmpdir(), 'site-'));
  await mkdir(join(work, 'page/assets'), { recursive: true });
  await writeFile(join(work, 'page/index.html'), 'ours');
  await writeFile(join(work, 'page/assets/one.avif'), 'picture');
  await make();

  theirs = createServer((request, response) => response.end(`theirs ${request.url}`));
  await new Promise<void>(done => theirs.listen(0, '127.0.0.1', done));
  shown = spawn(process.execPath, [
    join(made, 'try.mjs'),
    `http://127.0.0.1:${(theirs.address() as AddressInfo).port}`,
    ...['--port', `${port}`],
  ]);
  await new Promise((done, failed) => {
    shown.stdout?.once('data', done);
    shown.once('exit', () => failed(new Error('it stopped')));
  });
});

after(async () => {
  shown.kill();
  theirs.closeAllConnections();
  theirs.close();
  await rm(work, { recursive: true, force: true });
});

async function make() {
  const { stdout } = await run(process.execPath, [
    resolve(import.meta.dirname, '../make.ts'),
    ...['--page', join(work, 'page')],
    ...['--out', join(work, 'out')],
  ]);

  made = /files in (.+)/.exec(stdout)?.[1] ?? '';

  return /sha256 (\w{64})/.exec(stdout)?.[1];
}

const textAt = async (path: string) => (await fetch(site + path)).text();

test('the page is in its folder, and all else is the own server', async () => {
  assert.equal(await textAt('/rereaggie/'), 'ours');
  assert.equal(await textAt('/rereaggie/assets/one.avif'), 'picture');
  assert.equal(await textAt('/'), 'theirs /');
  assert.equal(await textAt('/api/search?q=a'), 'theirs /api/search?q=a');
});

test('without an address, or with a port that is none, it says how it is used', async () => {
  for (const given of [
    [],
    ['http://localhost:9', '--port', 'abc'],
    ['http://localhost:9', '--port', '70000'],
  ])
    await assert.rejects(run(process.execPath, [join(made, 'try.mjs'), ...given]), {
      code: 2,
      stdout: /node try\.mjs/,
    });
});

test('the license goes along', async () => {
  assert.match(await readFile(join(made, 'LICENSE'), 'utf8'), /^MIT License/);
});

test('the same files make the same archive', async () => {
  const [first, second] = [await make(), await make()];

  assert.ok(first);
  assert.equal(first, second);
});

test('an archive names each file and ends with how many there are', () => {
  const zip = zipOf([
    { name: 'a/one.txt', bytes: Buffer.from('one') },
    { name: 'two.txt', bytes: Buffer.alloc(0) },
  ]);

  assert.equal(zip.readUInt16LE(zip.length - 12), 2);
  assert.equal(zip.toString('latin1').split('a/one.txt').length - 1, 2);
});

test('the button leads to the folder that the page is in', async () => {
  const patch = await readFile(resolve(import.meta.dirname, '../open-in-rereaggie.patch'), 'utf8');

  assert.match(
    patch,
    /^\+.*href="\/rereaggie\/#\/\{encodeURIComponent\(\$page\.params\.slug\)\}" rel="external"/m,
  );
});
