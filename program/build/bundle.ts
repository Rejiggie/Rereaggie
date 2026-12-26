import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { dirname, join, resolve } from 'node:path';

const statement = /^import\s[^;]*?from\s+'([^']+)';\n/gm;

/** One file of all that this one imports. Everything lands side by side, so two files can't use one name for two things. */
export async function bundled(entry: string): Promise<string> {
  const done = new Set<string>();
  const outside = new Map<string, Set<string>>();
  const parts: string[] = [];

  const add = async (file: string): Promise<void> => {
    if (done.has(file)) return;

    done.add(file);

    const code = stripTypeScriptTypes(await readFile(file, 'utf8'));

    for (const [line, from = ''] of code.matchAll(statement))
      if (from.startsWith('.')) await add(resolve(dirname(file), from));
      else {
        const names = outside.get(from) ?? new Set();

        for (const name of namesIn(line)) names.add(name);
        outside.set(from, names);
      }

    parts.push(
      code
        .replace(statement, '')
        .replace(/^export /gm, '')
        .trim(),
    );
  };

  await add(resolve(entry));

  const imports = [...outside]
    .filter(([, names]) => names.size)
    .map(([from, names]) => `import { ${[...names].join(', ')} } from '${from}';`);

  return `${[...imports, ...parts].join('\n\n')}\n`;
}

function namesIn(line: string): string[] {
  return (/\{([^}]*)\}/.exec(line)?.[1] ?? '')
    .split(',')
    .map(name => name.trim())
    .filter(Boolean);
}

export const entryOfProgram = join(import.meta.dirname, '../src/program.ts');
