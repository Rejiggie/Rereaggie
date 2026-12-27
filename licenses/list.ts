import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { format, resolveConfig } from 'prettier';
import { isOpen, packagesOf, type Used } from './packages.ts';
import { type Other, type Part, partsOfPage, textOf } from './texts.ts';

const usage = `Lists everything of others that Re:reaggie uses, and stops at a license that isn't open source.

  node licenses/list.ts     writes THIRD-PARTY.md
    --check                 writes nothing, and stops when THIRD-PARTY.md is behind
    --page <folder>         writes licenses.txt into the built page, with every license text
    --node                  with the license of the Node that runs this, for the page inside the program`;

const root = resolve(import.meta.dirname, '..');
const { values } = parseArgs({
  options: {
    root: { type: 'string', default: root },
    check: { type: 'boolean', default: false },
    page: { type: 'string' },
    node: { type: 'boolean', default: false },
    help: { type: 'boolean', default: false },
  },
});

if (values.help) console.log(usage);
else await list();

async function list(): Promise<void> {
  const others = JSON.parse(readFileSync(join(import.meta.dirname, 'others.json'), 'utf8')) as Other[];
  const packages = packagesOf(
    values.root,
    others.flatMap(({ package: name }) => name ?? []),
  );

  for (const { name, license } of [...packages, ...others.filter(({ isNotOpen }) => !isNotOpen)])
    if (!isOpen(license)) complain(`${name}: "${license}" isn't on the list of open licenses.`);

  if (values.page) return writeTexts(values.page, packages, others);

  const file = join(root, 'THIRD-PARTY.md');
  const page = await format(pageOf(packages, others), { ...(await resolveConfig(file)), filepath: file });

  if (!values.check) writeFileSync(file, page);
  else if (read(file) !== page) complain('THIRD-PARTY.md is behind: run "node licenses/list.ts".');
}

function writeTexts(folder: string, packages: readonly Used[], others: readonly Other[]) {
  const parts: Part[] = [
    ...others
      .filter(({ isInProgramOnly }) => !isInProgramOnly || values.node)
      .map(({ text, ...other }) => ({
        ...other,
        text: read(text ? join(import.meta.dirname, 'texts', text) : licenseOfNode()).trim(),
      })),
    ...partsOfPage(read(join(folder, '3rdpartylicenses.txt')), packages),
  ];

  for (const { name, license, text, isNotOpen } of parts) {
    if (!isNotOpen && !isOpen(license)) complain(`${name}: "${license}" isn't on the list of open licenses.`);
    if (!text) complain(`${name} is in the page, but brings no license text.`);
  }

  writeFileSync(join(folder, 'licenses.txt'), textOf(parts));
}

function pageOf(packages: readonly Used[], others: readonly Other[]): string {
  const [apart, open] = [true, false].map(asked =>
    others.filter(({ isNotOpen = false }) => isNotOpen === asked),
  );
  const direct = packages.filter(({ isDirect }) => isDirect);
  const rest = packages.filter(({ isDirect, isForOneSystem }) => !isDirect && !isForOneSystem);
  const licenses = [...new Set(rest.map(({ license }) => license))].sort((a, b) => a.localeCompare(b, 'en'));

  return `# What Re:reaggie uses of others

Made by \`node licenses/list.ts\`. The license texts of all that goes along are in \`licenses.txt\`, in the page and in the program.

## In the page and the program

| What | From | License |
|---|---|---|
${open.map(({ name, what, license, source }) => `| ${what} | [${name}](${source}) | ${license} |`).join('\n')}

| Package | Version | License |
|---|---|---|
${direct.map(({ name, version, license, source }) => `| ${source ? `[${name}](${source})` : name} | ${version} | ${license} |`).join('\n')}

## Drawings

These stand apart from what is open source, and the license of Re:reaggie doesn't cover them.

| What | From | Terms |
|---|---|---|
${apart.map(({ name, what, license, source }) => `| ${what} | [${name}](${source}) | ${license} |`).join('\n')}

## What those need, and what builds it

More packages, each under one of these licenses. Most stay on the computer that builds it.

${licenses.map(license => `- ${license}`).join('\n')}
`;
}

/** Node's download has it beside the program on Windows, and one folder up everywhere else. */
function licenseOfNode(): string {
  const folder = dirname(process.execPath);

  const file = join(process.platform === 'win32' ? folder : dirname(folder), 'LICENSE');

  if (!existsSync(file)) throw new Error(`Node's own license isn't at ${file}: take Node from nodejs.org.`);

  return file;
}

function read(file: string): string {
  return readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
}

function complain(about: string) {
  console.error(about);
  process.exitCode = 1;
}
