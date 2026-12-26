import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { promisify } from 'node:util';
import { bundled, entryOfProgram } from '../build/bundle.ts';
import { icnsOf, infoOf } from '../build/mac.ts';
import { tarOf } from '../build/tar.ts';
import { dressed } from '../build/windows.ts';

const run = promisify(execFile);

async function inFolder(act: (folder: string) => Promise<void>) {
  const folder = await mkdtemp(join(tmpdir(), 'rereaggie-test-'));

  try {
    await act(folder);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

describe('the one file of the program', () => {
  test('holds all of it, asks for nothing but what Node has, and runs', () =>
    inFolder(async folder => {
      const code = await bundled(entryOfProgram);
      const from = [...code.matchAll(/^import .* from '([^']+)';$/gm)].map(([, name]) => name);

      assert.ok(from.length > 5);
      assert.ok(from.every(name => name!.startsWith('node:')));
      await writeFile(join(folder, 'program.mjs'), code);
      await run(process.execPath, ['--check', join(folder, 'program.mjs')]);
    }));

  test(
    'on Windows it has its own name and icon, no console and no signature of another',
    { skip: process.platform !== 'win32' },
    () =>
      inFolder(async folder => {
        const file = join(folder, 'Rereaggie.exe');
        const icon = await readFile(join(import.meta.dirname, '../icon/icon.ico'));
        const made = dressed(await readFile(process.execPath), {
          name: 'Re:reaggie',
          maker: 'Rejiggie',
          version: '1.2.3',
          file: 'Rereaggie.exe',
          icon,
        });
        const header = made.readUInt32LE(0x3c) + 24;

        assert.equal(made.readUInt16LE(header + 68), 2);
        assert.equal(made.readUInt32LE(header + 112 + 4 * 8), 0);
        assert.ok(made.includes(icon.subarray(icon.readUInt32LE(6 + 5 * 16 + 12))));
        await writeFile(file, made);
        assert.equal((await run(file, ['-p', '6 * 7'])).stdout.trim(), '42');

        const { stdout } = await run('powershell.exe', [
          '-NoProfile',
          '-Command',
          `$v = (Get-Item '${file}').VersionInfo; "$($v.FileDescription)|$($v.CompanyName)|$($v.ProductVersion)"`,
        ]);

        assert.equal(stdout.trim(), 'Re:reaggie|Rejiggie|1.2.3');
      }),
  );

  test('for macOS it has both pictures and its version', async () => {
    const read = (name: string) => readFile(join(import.meta.dirname, '../icon', name));
    const [small, large] = [await read('icon-128.png'), await read('icon.png')];
    const icns = icnsOf(small, large);

    assert.equal(icns.toString('latin1', 0, 4), 'icns');
    assert.equal(icns.readUInt32BE(4), icns.length);
    assert.equal(icns.toString('latin1', 8, 12), 'ic07');
    assert.ok(icns.subarray(16, 16 + small.length).equals(small));
    assert.equal(icns.toString('latin1', 16 + small.length, 20 + small.length), 'ic09');
    assert.ok(icns.subarray(24 + small.length).equals(large));
    assert.match(infoOf('1.2.3'), /<key>CFBundleShortVersionString<\/key><string>1\.2\.3<\/string>/);
  });

  test('an archive keeps that it is a program', () =>
    inFolder(async folder => {
      const bytes = Buffer.from('#!/bin/sh\n');

      await writeFile(
        join(folder, 'try.tar.gz'),
        tarOf([{ name: 'rereaggie', bytes, isProgram: true }], new Date('2027-01-02T03:04:05Z')),
      );

      const { stdout } = await run('tar', ['-tvzf', 'try.tar.gz'], { cwd: folder });

      assert.match(stdout, /^-rwxr-xr-x .* rereaggie\s*$/);
    }));
});
