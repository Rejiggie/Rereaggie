import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import ts from 'typescript';

const root = join(import.meta.dirname, '..');
const theirs = join(root, 'node_modules/reaggie/src/lib/room/side-panel/emojis.ts');
const out = join(root, 'src/app/room/emote-names.ts');

export function namesIn(source: string): string[] {
  const file = ts.createSourceFile('emojis.ts', source, ts.ScriptTarget.Latest);
  let list = file.statements.find(ts.isExportAssignment)?.expression;

  while (list && ts.isAsExpression(list)) list = list.expression;

  if (!list || !ts.isArrayLiteralExpression(list)) return [];

  return list.elements.flatMap(entry => {
    const name = ts.isArrayLiteralExpression(entry) ? entry.elements[0] : undefined;

    return name && ts.isStringLiteral(name) ? [name.text] : [];
  });
}

export async function writeEmoteNames(): Promise<void> {
  const names = namesIn(await readFile(theirs, 'utf8'));

  if (!names.length) throw new Error("Reaggie's list of emotes is not where it was.");

  const text = `export const theirEmotes: readonly string[] = ${JSON.stringify(names, undefined, 2)};\n`;

  if (text !== (await readFile(out, 'utf8').catch(() => ''))) await writeFile(out, text);
}

if (import.meta.main) await writeEmoteNames();
