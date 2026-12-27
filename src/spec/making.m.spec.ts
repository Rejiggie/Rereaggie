import {
  NewReaggieRoom,
  StagedReaggie,
  fieldsOf,
  newReaggieRoom,
  secondsOf,
  withFlips,
} from '../app/making.m';
import { laid } from './laid';

const puzzle = laid(6, 4);

const staged = (part: Partial<StagedReaggie> = {}): StagedReaggie => ({
  pieceTarget: 24,
  pieceAspect: 1,
  width: 800,
  height: 450,
  ...part,
});

describe('a new Reaggie room', () => {
  const room = (part: Partial<NewReaggieRoom> = {}): NewReaggieRoom => ({ ...newReaggieRoom(), ...part });

  it('posts only the choices that are on, and Jig-chan only with the jukebox', () => {
    const sizes = [staged()];
    const fields = fieldsOf(
      room({ name: ' Lake ', choices: { jigchan: true, hidePreview: true, nolock: true, rotting: true } }),
      [puzzle],
      sizes,
    );

    expect(fields).toMatchObject({
      name: 'Lake',
      size: '800,450',
      pieces: '24',
      nolock: 'yes',
      preview: 'hide',
    });
    expect(fields).not.toHaveProperty('jigchan');
    expect(fields).not.toHaveProperty('listable');
    expect(fieldsOf(room({ choices: { jigchan: true, juke: true } }), [puzzle], sizes)).toHaveProperty(
      'jigchan',
      'yes',
    );
  });

  it('has an address that its own page can open', () => {
    const at = (address: string) => fieldsOf(room({ address }), [puzzle], [staged()])['urlname'];

    expect([" Juno's room ", 'v1.0', 'tea / cake?', ''].map(at)).toEqual([
      "Juno's-room",
      'v1.0',
      'tea-cake-',
      '',
    ]);
  });

  it('posts how two-sided puzzles turn over', () => {
    const sizes = [staged(), staged({ width: 300, height: 300 })];
    const posted = (flips: Partial<NewReaggieRoom['flips']>) => {
      const made = room({ choices: { flipping: true }, flips: { ...newReaggieRoom().flips, ...flips } });

      return JSON.parse(fieldsOf(made, [puzzle], sizes)['puzzles']) as object[];
    };

    expect(posted({})).toEqual([
      { front: 0, frontRot: 0, back: 1, backRot: 0, fit: 'pad', fitted: 'back', startFace: 'random' },
    ]);
    expect(posted({ self: 'only', every: [60, 20] })).toEqual([
      expect.objectContaining({ autoflip: 'only', autoflipTimes: [60, 20], startFace: 'front' }),
    ]);
    expect(posted({ linked: true, start: 'back', fit: 'crop' })).toEqual([
      expect.objectContaining({ linked: true, startFace: 'back', fit: 'crop' }),
    ]);
    expect(posted({ fitted: 'front' })).toEqual([expect.objectContaining({ fitted: 'front' })]);
  });

  it('reads the seconds between flips', () => {
    expect(secondsOf('60, 20')).toEqual([60, 20]);
    expect(secondsOf(' 2 ')).toEqual([2]);

    for (const text of ['', '1', '3601', '4.5', 'soon', '5,'.repeat(33)])
      expect(secondsOf(text)).toBeUndefined();
  });

  it('sends a key only for a listed room', () => {
    const sizes = [staged()];

    expect(fieldsOf(room({ key: 'x' }), [puzzle], sizes)).toHaveProperty('key', 'x');
    expect(fieldsOf(room({ key: 'x', choices: {} }), [puzzle], sizes)).not.toHaveProperty('key');
  });

  it('sends the word that colors a name behind it, with nothing that could be taken for one before it', () => {
    const named = (part: Partial<NewReaggieRoom>) => fieldsOf(room(part), [puzzle], [staged()]);

    expect(named({ name: ' Ready? ' })['name']).toBe('Ready?');
    expect(named({ name: ' Ready? ', titleSuffix: '?violet' })['name']).toBe('Ready\uff1f?violet');
    expect(named({ name: 'a'.repeat(50), titleSuffix: '?violet' })['name']).toBe(`${'a'.repeat(40)}?violet`);

    const alone = named({ name: 'Lake', titleSuffix: '?violet', solo: true });

    expect(alone).toMatchObject({ name: 'Lake', rainbow: 'yes' });
  });
});

describe('puzzles of a new Reaggie room that differ', () => {
  const posted = (puzzles: readonly StagedReaggie[], part: Partial<NewReaggieRoom> = {}) => {
    const room = { ...newReaggieRoom(), ...part };
    const fronts = puzzles.filter((_, at) => !room.choices.flipping || at % 2 === 0);
    const fields = fieldsOf(
      room,
      fronts.map(() => puzzle),
      puzzles,
    );

    return {
      size: fields['size'],
      puzzles: JSON.parse(fields['puzzles']) as Record<string, unknown>[],
    };
  };

  it('tells the server the size of the file of a turned picture, and how it is turned', () => {
    const made = posted([staged({ width: 450, height: 800, turns: 1 }), staged()]);

    expect(made.size).toBe('800,450;800,450');
    expect(made.puzzles.map(({ frontRot }) => frontRot)).toEqual([1, 0]);
  });

  it('flips each pair by its own rules, and lets the last have no back', () => {
    const rules = newReaggieRoom().flips;
    const five = withFlips(
      Array.from({ length: 5 }, () => staged()),
      2,
      { ...rules, self: 'on', every: [20] },
    );
    const { puzzles } = posted(five, { choices: { flipping: true } });

    expect(puzzles.map(({ front, back }) => [front, back])).toEqual([
      [0, 1],
      [2, 3],
      [4, undefined],
    ]);
    expect(puzzles.map(({ autoflipTimes }) => autoflipTimes)).toEqual([undefined, [20], undefined]);
    expect(puzzles[2]).not.toHaveProperty('startFace');
    expect(withFlips(five, 2)[2].flips).toBeUndefined();
  });

  it('says that pieces flip only for pairs of one size, and names the backs of the others all the same', () => {
    const flips = (...puzzles: StagedReaggie[]) => {
      const fields = fieldsOf(
        { ...newReaggieRoom(), choices: { flipping: true } },
        puzzles.filter((_, at) => at % 2 === 0).map(() => puzzle),
        puzzles,
      );
      const [{ back }] = JSON.parse(fields['puzzles']) as { back?: number }[];

      return [fields['flipping'], back];
    };
    const tall = staged({ width: 450, height: 800 });

    expect(flips(staged(), staged())).toEqual(['yes', 1]);
    expect(flips(staged(), tall)).toEqual([undefined, 1]);
    expect(flips(staged(), staged(), staged())).toEqual([undefined, 1]);
    expect(flips(staged())).toEqual([undefined, undefined]);
  });

  it('plays a video at its pace, or holds it still until it is solved', () => {
    const films = {
      slow: { speed: 0.25, resets: true },
      still: { speed: 0.5, resets: false, hold: 3 },
      own: { speed: 1, resets: true },
    };
    const { puzzles } = posted(
      ['slow', 'still', 'own'].map(picture => staged({ picture })),
      { films },
    );

    expect(puzzles[0]).toMatchObject({ frontSpeed: 0.25, frontSpeedReset: true });
    expect(puzzles[1]).toMatchObject({ frontHold: 3 });
    expect(puzzles[1]).not.toHaveProperty('frontSpeed');
    expect(puzzles[2]).not.toHaveProperty('frontSpeed');
    expect(
      posted([staged({ picture: 'own' }), staged({ picture: 'slow' })], {
        films,
        choices: { flipping: true },
      }).puzzles[0],
    ).toMatchObject({ backSpeed: 0.25, backSpeedReset: true });
  });
});
