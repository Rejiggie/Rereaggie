import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const app = join(__dirname, '../app');
const files = readdirSync(app, { recursive: true, encoding: 'utf8' }).filter(file => file.endsWith('.ts'));
const code = files.map(file => readFileSync(join(app, file), 'utf8')).join('\n');

const passedOn = ['key', 'this._key', 'this._config.storageKey', 'this._openKey'];

function valuesOf(name: string): string[] {
  if (/^['`]/.test(name)) return [name.slice(1)];

  return [...code.matchAll(new RegExp(`const ${name} = (?:\\([^)]*\\) => )?['\`]([^'\`]+)`, 'g'))].map(
    ([, value]) => value,
  );
}

describe('what this app keeps in the browser', () => {
  it("has names of its own, for jiggie.fun's page keeps its things in the same storage", () => {
    const calls =
      /(?:storeJson|storeText|\.setItem|\.removeItem|new BroadcastChannel)\(\s*('[^']*'|`[^`]*`|[\w.]+)/g;
    const names = new Set([...code.matchAll(calls)].map(([, name]) => name));
    const configs = [...code.matchAll(/storageKey: ['`]([^'`]+)/g)].map(([, value]) => value);
    const known = [...names].filter(name => !passedOn.includes(name));
    const values = [...known.flatMap(valuesOf), ...configs];

    expect(values.length).toBeGreaterThan(10);
    expect(known.filter(name => !valuesOf(name).length)).toEqual([]);
    expect(values.filter(value => !/^rejiggie[-:]/.test(value))).toEqual([]);
  });
});
