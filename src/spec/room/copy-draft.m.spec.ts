import { StagedPuzzle, stagedOf } from 'rejiggie-client/puzzle-picker/staged.m';
import { defaultCutSettings } from 'rejiggie-client/tabletop/cut/cut.m';
import { defaultPuzzle } from 'rejiggie-client/tabletop/tabletop.svc';
import {
  LaidPuzzle,
  NewReaggieRoom,
  RoomChoice,
  StagedReaggie,
  fieldsOf,
  newReaggieRoom,
} from '../../app/making.m';
import { draftOf } from '../../app/room/copy-draft.m';
import { ReaggieRoomFacts } from '../../app/room/room-store';
import { soloRoomOf } from '../../app/solo/solo.m';

const staged = (picture: string, rows: number, cols: number, turns?: number): StagedReaggie => ({
  ...stagedOf(defaultPuzzle),
  picture,
  width: turns ? 900 : 1200,
  height: turns ? 1200 : 900,
  pieceTarget: rows * cols,
  ...(turns ? { turns } : {}),
});

const laid = (rows: number, cols: number, left: number): LaidPuzzle => ({
  width: 1200,
  height: 900,
  rows,
  cols,
  bags: [
    {
      id: 0,
      name: '',
      color: '',
      presolved: false,
      pieces: Array.from({ length: rows * cols }, (_, at) => at),
    },
  ],
  places: Array.from({ length: rows * cols }, (_, at) => [
    left + (at % cols) * 100,
    Math.floor(at / cols) * 100,
  ]),
});

function factsOf(room: NewReaggieRoom, puzzles: readonly LaidPuzzle[], sides: readonly StagedReaggie[]) {
  const fields = fieldsOf(room, puzzles, sides, () => 0);
  const isOn = (field: string) => fields[field] === 'yes';
  const { facts } = soloRoomOf(fields, {
    id: 'solo~1',
    madeAt: 0,
    pictures: sides.map(({ picture }) => picture!),
  });

  return {
    ...facts,
    tags: JSON.parse(fields['tags']) as string[],
    nsfw: isOn('nsfw'),
    juke: isOn('juke'),
    jukemusic: isOn('jukemusic'),
    jigchan: isOn('jigchan'),
    scores: isOn('scores'),
    votekick: isOn('votekick'),
    auth: isOn('auth'),
    anon: isOn('forceanon'),
    ext: {
      ...facts.ext,
      selfdestruct: isOn('sd'),
      ocensoredCount: (JSON.parse(fields['censor'] ?? '[]') as number[]).length,
      layouts: JSON.parse(fields['layouts']) as unknown,
    },
  } as unknown as ReaggieRoomFacts;
}

const pictures = (sides: readonly StagedReaggie[]) =>
  new Map<string, StagedPuzzle>(
    sides.map(({ picture }) => [picture!, { ...staged(`held-${picture}`, 1, 1), name: picture! }]),
  );

function copyOf(room: NewReaggieRoom, puzzles: readonly LaidPuzzle[], sides: readonly StagedReaggie[]) {
  return draftOf(factsOf(room, puzzles, sides), pictures(sides));
}

const chosen = (copy: ReturnType<typeof copyOf>) =>
  Object.entries(copy.settings['choices'] as Record<string, boolean>)
    .filter(([, on]) => on)
    .map(([choice]) => choice);

const plain: NewReaggieRoom = { ...newReaggieRoom(), name: 'Tea', tags: ['lake'], choices: {} };

describe('what a copy of a room puts in the form', () => {
  it('is its name, tags, pictures and pieces', () => {
    const copy = copyOf(plain, [laid(3, 4, 0)], [staged('a.png', 3, 4)]);

    expect(copy.name).toBe('Tea');
    expect(copy.settings).toMatchObject({ tags: ['lake'], heldBack: 0, cut: defaultCutSettings });
    expect(chosen(copy)).toEqual([]);
    expect(copy.staged).toHaveLength(1);
    expect(copy.staged[0]).toMatchObject({ picture: 'held-a.png', pieceTarget: 12, pieceAspect: 1 });
    expect(copy.films).toEqual({});
  });

  it('stands among the public rooms only where the room does, for everybody', () => {
    const facts = factsOf(plain, [laid(3, 4, 0)], [staged('a.png', 3, 4)]);
    const isListed = (key?: string | null) =>
      (draftOf({ ...facts, key }, new Map()).settings['choices'] as Record<string, boolean>)['listable'];

    expect(isListed('')).toBe(true);
    expect(isListed()).toBe(false);
    expect(isListed(null)).toBe(false);
    expect(isListed('lake')).toBe(false);
  });

  it('keeps scores and votes as a new room has them, where the room itself knew neither', () => {
    const {
      scores: _,
      votekick: __,
      ...alone
    } = factsOf(plain, [laid(3, 4, 0)], [staged('a.png', 3, 4)]) as ReaggieRoomFacts & { votekick?: boolean };

    expect(chosen(draftOf(alone, pictures([staged('a.png', 3, 4)])))).toEqual(['scores', 'votekick']);
  });

  it('tells the rows and columns it has to come out with', () => {
    const copy = copyOf(plain, [laid(2, 12, 0)], [staged('a.png', 2, 12)]);

    expect(copy.grids).toEqual([{ rows: 2, cols: 12 }]);
  });

  it('keeps turns and both sides of two-sided pieces, and how they flip', () => {
    const flips = {
      ...plain.flips,
      linked: true,
      self: 'on' as const,
      every: [30, 10],
      fit: 'crop' as const,
    };
    const copy = copyOf(
      { ...plain, flips, choices: { flipping: true, rotation: true } },
      [laid(3, 4, 0)],
      [staged('a.png', 3, 4, 1), staged('b.png', 0, 0)],
    );

    expect(chosen(copy)).toEqual(['rotation', 'flipping']);
    expect(copy.staged.map(({ pieceTarget, turns }) => [pieceTarget, turns])).toEqual([
      [6, 1],
      [6, undefined],
    ]);
    expect(copy.staged[0]).toMatchObject({ width: 900, height: 1200 });
    expect(copy.settings['flips']).toMatchObject({ linked: true, self: 'on', every: [30, 10], fit: 'crop' });
  });

  it('keeps several puzzles, mixed or apart', () => {
    const sides = [staged('a.png', 3, 4), staged('b.png', 2, 3)];
    const apart = copyOf(plain, [laid(3, 4, 0), laid(2, 3, 5000)], sides);
    const mixed = copyOf(plain, [laid(3, 4, 0), laid(2, 3, 50)], sides);

    expect(apart.staged.map(({ pieceTarget }) => pieceTarget)).toEqual([12, 6]);
    expect(chosen(apart)).toEqual([]);
    expect(chosen(mixed)).toEqual(['mixsets']);
  });

  it('has every rule, the cut, the films and the held back pieces as they were sent', () => {
    const rules: RoomChoice[] = [
      'nsfw',
      'juke',
      'jukemusic',
      'jigchan',
      'scores',
      'votekick',
      'auth',
      'sd',
      'forceanon',
      'hidePreview',
      'nomultisel',
      'nolock',
      'norect',
      'nostack',
      'sticky',
      'rotting',
      'square',
    ];
    const cut = {
      tabSize: 0.12,
      jitter: 0.2,
      cornerJitter: 0.3,
      zigzag: true,
      fakeEdgeChance: 0.25,
      noEdge: true,
    };
    const copy = copyOf(
      {
        ...plain,
        cut,
        heldBack: 4,
        films: { 'a.png': { speed: 0.5, resets: true } },
        choices: Object.fromEntries(rules.map(rule => [rule, true])),
      },
      [laid(3, 4, 0)],
      [staged('a.png', 3, 4)],
    );

    expect(chosen(copy)).toEqual(rules);
    expect(copy.settings).toMatchObject({ cut, heldBack: 4 });
    expect(copy.films).toEqual({ 'held-a.png': { speed: 0.5, resets: true } });
  });

  it('tells by the shape that the front was stretched to the back', () => {
    const sides = [staged('a.png', 3, 4), staged('b.png', 3, 4)];
    const facts = factsOf({ ...plain, choices: { flipping: true } }, [laid(3, 4, 0)], sides);
    const held = pictures(sides);

    held.set('b.png', { ...held.get('b.png')!, width: 900 });

    const copy = draftOf({ ...facts, sets: [{ ...facts.sets[0], width: 900, height: 900 }] }, held);

    expect(copy.settings['flips']).toMatchObject({ fit: 'stretch', fitted: 'front' });
  });

  it('gets the held back and mixed pieces of a room played alone', () => {
    const copyOfAlone = (room: NewReaggieRoom, puzzles: readonly LaidPuzzle[], names: string[]) => {
      const sides = names.map(name => staged(name, 3, 4));
      const { facts } = soloRoomOf(
        fieldsOf(room, puzzles, sides, () => 0),
        {
          id: 'solo~1',
          madeAt: 0,
          pictures: names,
        },
      );

      return draftOf(facts, pictures(sides));
    };

    expect(copyOfAlone({ ...plain, heldBack: 3 }, [laid(3, 4, 0)], ['a.png']).settings['heldBack']).toBe(3);
    expect(chosen(copyOfAlone(plain, [laid(3, 4, 0), laid(3, 4, 50)], ['a.png', 'b.png']))).toContain(
      'mixsets',
    );
    expect(chosen(copyOfAlone(plain, [laid(3, 4, 0), laid(3, 4, 5000)], ['a.png', 'b.png']))).not.toContain(
      'mixsets',
    );
  });
});
