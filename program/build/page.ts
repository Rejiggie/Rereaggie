import { readdir } from 'node:fs/promises';
import { join, relative } from 'node:path';

export async function filesOf(page: string): Promise<string[]> {
  const entries = await readdir(page, { recursive: true, withFileTypes: true });

  return entries
    .filter(entry => entry.isFile())
    .map(entry => relative(page, join(entry.parentPath, entry.name)).replaceAll('\\', '/'))
    .sort();
}
