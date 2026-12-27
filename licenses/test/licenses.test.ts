import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { isOpen, packagesOf } from '../packages.ts';
import { partsOfPage, textOf } from '../texts.ts';

let root: string;

before(async () => {
  root = await mkdtemp(join(tmpdir(), 'licenses-'));
  await describe('', { dependencies: { one: '1' }, devDependencies: { tool: '1', shared: '1' } });
  await describe('node_modules/one', {
    name: 'one',
    license: 'MIT',
    repository: { url: 'git+https://example.org/one.git' },
    dependencies: { shared: '1' },
    optionalDependencies: { elsewhere: '1' },
  });
  await describe('node_modules/one/node_modules/shared', {
    name: 'shared',
    version: '2.0.0',
    license: 'ISC',
  });
  await describe('node_modules/shared', { name: 'shared', version: '1.0.0', licenses: [{ type: 'MIT' }] });
  await describe('node_modules/tool', { name: 'tool', repository: 'maker/tool', os: ['linux'] });
});

after(() => rm(root, { recursive: true, force: true }));

async function describe(folder: string, about: object) {
  await mkdir(join(root, folder), { recursive: true });
  await writeFile(join(root, folder, 'package.json'), JSON.stringify({ version: '1.0.0', ...about }));
}

test('a license is open when everything it asks at once is, or one of its choices', () => {
  assert.ok(isOpen('MIT'));
  assert.ok(isOpen('(CC-BY-4.0 AND MIT)'));
  assert.ok(isOpen('(GPL-3.0 OR MIT)'));
  assert.ok(!isOpen('Apache-2.0 AND LGPL-3.0-or-later'));
  assert.ok(!isOpen('SEE LICENSE IN LICENSE.md'));
  assert.ok(!isOpen('none named'));
});

test('every package is found once per version, and those the page itself names stand out', () => {
  assert.deepEqual(
    packagesOf(root).map(({ name, version, license, isDirect }) => [name, version, license, isDirect]),
    [
      ['one', '1.0.0', 'MIT', true],
      ['shared', '1.0.0', 'MIT', false],
      ['shared', '2.0.0', 'ISC', false],
      ['tool', '1.0.0', 'none named', false],
    ],
  );
});

test('a package for one system is known as such', () => {
  assert.deepEqual(
    packagesOf(root).flatMap(({ name, isForOneSystem }) => (isForOneSystem ? name : [])),
    ['tool'],
  );
});

test('a package told about apart is left out, with all it needs', () => {
  assert.deepEqual(
    packagesOf(root, ['one']).map(({ name, version }) => `${name} ${version}`),
    ['shared 1.0.0', 'tool 1.0.0'],
  );
});

test('the address of its source is one to click', () => {
  const [one, , , tool] = packagesOf(root);

  assert.equal(one?.source, 'https://example.org/one');
  assert.equal(tool?.source, 'https://github.com/maker/tool');
});

test('a package that is only in this project has no address to click', async () => {
  const other = await mkdtemp(join(tmpdir(), 'licenses-'));
  const here = { name: 'here', version: '1.0.0', license: 'MIT' };

  await mkdir(join(other, 'node_modules/here'), { recursive: true });
  await writeFile(join(other, 'package.json'), JSON.stringify({ dependencies: { here: 'file:here.tgz' } }));
  await writeFile(join(other, 'node_modules/here/package.json'), JSON.stringify(here));

  const packages = packagesOf(other);
  const written = `\n${'-'.repeat(80)}\nPackage: here\nLicense: "MIT"\n\nCopyright Here\n`;

  assert.equal(packages[0]?.source, undefined);
  assert.equal(textOf(partsOfPage(written, packages)), 'here\nMIT\n\nCopyright Here\n');
  await rm(other, { recursive: true });
});

test('a package that should be there and is not stops it', async () => {
  const other = await mkdtemp(join(tmpdir(), 'licenses-'));

  await writeFile(join(other, 'package.json'), JSON.stringify({ dependencies: { gone: '1' } }));
  assert.throws(() => packagesOf(other), /gone isn't installed/);
  await rm(other, { recursive: true });
});

test('the texts are those of what the build put in the page', () => {
  const line = '-'.repeat(80);
  const written = `\n${line}\nPackage: one\nLicense: "MIT"\n\nCopyright One\n${line}\nPackage: two\nLicense: "ISC"\n\n${line}\n`;
  const parts = partsOfPage(written, packagesOf(root));

  assert.deepEqual(
    parts.map(({ name, license, text }) => [name, license, text]),
    [
      ['one', 'MIT', 'Copyright One'],
      ['two', 'ISC', ''],
    ],
  );
  assert.match(
    textOf(parts),
    /^one\nMIT\nhttps:\/\/example\.org\/one\n\nCopyright One\n\n-{80}\n\ntwo\nISC\n/,
  );
});
