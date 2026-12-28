import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { songSources } from '../app/room/song-search.m';

const index = readFileSync(join(__dirname, '../index.html'), 'utf8');
const policy = /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/.exec(index)?.[1] ?? '';
const rules = new Map(
  policy.split(';').map(rule => {
    const [name, ...allowed] = rule.trim().split(/\s+/);

    return [name, allowed] as const;
  }),
);
const outside = (name: string) => rules.get(name)?.filter(source => source.startsWith('http'));

describe('what the page may load', () => {
  it('is settled before anything is loaded', () => {
    expect(index.indexOf('Content-Security-Policy')).toBeLessThan(
      index.search(/<(link|script|style|base)\b/),
    );
  });

  it('is nothing that is not named, and no script from outside or in the page itself', () => {
    expect(rules.get('default-src')).toEqual(["'none'"]);
    expect(rules.get('script-src')).toEqual(["'self'"]);
  });

  it('asks only the servers that the page needs', () => {
    expect(outside('connect-src')).toEqual([
      'https://translate.googleapis.com',
      'https://clients5.google.com',
      ...songSources,
    ]);
    expect(outside('img-src')).toEqual(songSources);
    expect([...rules.keys()].filter(name => outside(name!)?.length)).toEqual(['img-src', 'connect-src']);
  });
});
