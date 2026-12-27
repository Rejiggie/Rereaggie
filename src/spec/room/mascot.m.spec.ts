import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { costumeLayers } from 'rejiggie-client/helper/sprite.m';
import { costumeOf } from '../../app/room/mascot.m';
import { readSprite, sheetOf } from '../../../scripts/sprite';

const room = join(__dirname, '../../../node_modules/reaggie/src/room');
const names = sheetOf(
  readSprite(readFileSync(join(room, 'jiggie.aseprite'))),
  readFileSync(join(room, 'jiggie-anim.bin')),
).layers.map(layer => layer.name);

const drawnFor: readonly [string, ...string[]][] = [
  ['Normal_Uniform', 'normal'],
  ['Summer_Unifrom', 'sailor'],
  ['Messy hair', 'messy'],
  ['Bowl cut', 'bowl'],
  ['Mushroom', 'mushroom'],
  ['Twintails', 'twintails'],
  ['TT_blue', 'sailor', 'twintails'],
  ['Ribbon_Long', 'ribbon'],
  ['RB_blue', 'sailor', 'ribbon'],
  ['Jig-ears Ribbon', 'jearl'],
  ['Jig-ears', 'jear'],
  ['Rupolph Jig', 'rudolph'],
  ['Refular_Uniform', 'normal2'],
  ['Sailor Uniform Copy', 'sailor2'],
  ['Gie santa', 'giesanta'],
  ['Long_hair', 'long'],
  ['Puffy_hair', 'puffy'],
  ['Rimo_hair', 'rimo'],
  ['M_hair Copy', 'braided'],
  ['Gie-ears', 'gear'],
  ['gea', 'gearl'],
  ['Rudolph Head', 'rudolph'],
  ['Santa hat', 'hat'],
];

const mascots = [
  { hairs: ['bowl', 'messy', 'mushroom', 'ribbon', 'twintails'], ears: 'jear' },
  { hairs: ['rimo', 'long', 'braided', 'puffy'], ears: 'gear' },
];

const theirs: string[][] = [
  ...['sailor', 'sailor2', 'normal', 'normal2'].flatMap(cloth =>
    mascots.flatMap(({ hairs, ears }) =>
      hairs.flatMap(hair => [
        [cloth, hair],
        [cloth, hair, ears],
      ]),
    ),
  ),
  ['rudolph'],
  ...['braided', 'rimo', 'puffy', 'long'].map(hair => ['giesanta', 'hat', hair]),
];

const ours = (variant: number) => costumeLayers(costumeOf(variant)).map(layer => names[layer]);

describe('the costume of a Jig-chan', () => {
  it("draws the layers jiggie.fun's page draws for each of its 77 numbers", () => {
    expect(theirs).toHaveLength(77);

    theirs.forEach((flags, variant) => {
      const layers = drawnFor.filter(([, ...needs]) => needs.every(need => flags.includes(need)));

      expect([variant, ...ours(variant)]).toEqual([variant, ...layers.map(([name]) => name)]);
    });
  });

  it('makes an unknown number an ordinary one without ears', () => {
    expect([-1, 77, 1000].map(ours)).toEqual(Array(3).fill(['Normal_Uniform', 'Messy hair']));
  });
});
