import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { folders } from '../../scripts/art-names';
import { castOf } from '../../node_modules/rejiggie-client/lib/app/features/mascots/cast.m';
import {
  backgrounds,
  banners,
  seasonOn,
  skies,
} from '../../node_modules/rejiggie-client/lib/app/features/season/season.m';
import { seasons } from '../app/seasons';

const root = join(__dirname, '../..');
const assets = join(root, 'node_modules/rejiggie-client/assets');

function listed(folder: string): string[] {
  const file = join(assets, folder, 'images.json');

  return existsSync(file) ? Object.keys(JSON.parse(readFileSync(file, 'utf8'))) : [];
}

const pictures = (folder: string) => [
  ...listed(folder),
  ...Object.keys(folders[folder] ?? {}),
  ...(existsSync(join(root, 'art', folder)) ? readdirSync(join(root, 'art', folder)) : []),
];

function named(part: 'background' | 'mascots' | 'sky' | 'banner'): string[] {
  const all: Partial<Record<typeof part, string>>[] = seasons;

  return [...new Set(all.flatMap(season => season[part] ?? []))];
}

describe('the seasons of the front page', () => {
  it('have every background, sky and banner that they name', () => {
    const has = (names: readonly string[], all: readonly string[]) =>
      names.filter(name => !all.includes(name));

    expect(has(named('background'), backgrounds)).toEqual([]);
    expect(has(named('background'), pictures('backgrounds'))).toEqual([]);
    expect(has(named('sky'), skies)).toEqual([]);
    expect(has(named('banner'), banners)).toEqual([]);
    expect(has(named('banner'), pictures('ui'))).toEqual([]);
  });

  it('have the picture and the movement of every mascot', () => {
    const mascots = new Set(
      named('mascots').flatMap(cast =>
        [0, 1, 2, 3].flatMap(visit => Object.values(castOf(cast, visit) ?? { unknown: cast })),
      ),
    );
    const own = listed('mascots');
    const missing = [...mascots].filter(
      mascot =>
        !own.some(name => name.startsWith(`${mascot}/`) && name.endsWith('.png')) ||
        !existsSync(join(assets, 'mascots', mascot, `${mascot}.bin`)),
    );

    expect(mascots.size).toBe(6);
    expect(missing).toEqual([]);
  });

  it("are Rejiggie's, without King's Day", () => {
    expect(seasonOn(seasons as never, '12-10')?.name).toBe('Christmas');
    expect(seasonOn(seasons as never, '04-27')).toBeUndefined();
    expect(seasonOn(seasons as never, '07-20')?.banner).toBeUndefined();
  });
});
