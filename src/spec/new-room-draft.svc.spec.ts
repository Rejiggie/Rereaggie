import { totalOf } from 'rejiggie-client/puzzle-picker/staged.m';
import { scriptedAs } from 'rejiggie-client/scripts/ways.m';
import { defaultPuzzle } from 'rejiggie-client/tabletop/tabletop.svc';
import { keepLastRoom, keepUnmadeRoom, lastRoom, unmadeRoom } from '../app/lobby/new-jiggie-room/last-room';
import { ReaggieRoomFacts } from '../app/room/room-store';
import { listingOf, soloRoomOf } from '../app/solo/solo.m';
import { fakeDraft, picture, sentFor } from './fake-draft';

describe('the draft of a room for jiggie.fun', () => {
  beforeEach(() => {
    const storage = () => {
      const held = new Map<string, string>();

      return {
        getItem: (key: string) => held.get(key) ?? null,
        setItem: (key: string, value: string) => void held.set(key, value),
        removeItem: (key: string) => void held.delete(key),
      };
    };

    Object.assign(globalThis, { localStorage: storage(), sessionStorage: storage() });
  });

  afterEach(() => {
    delete (globalThis as Record<string, unknown>)['localStorage'];
    delete (globalThis as Record<string, unknown>)['sessionStorage'];
  });

  it('starts public, with scores and votes to kick, and without solving by stacking', () => {
    const { draft } = fakeDraft();
    const on = Object.entries(draft.room.choices).flatMap(([choice, isOn]) => (isOn ? [choice] : []));

    expect(on).toEqual(['listable', 'scores', 'votekick', 'nostack']);
    expect(draft).toMatchObject({ name: '', address: '', layout: 'ring' });

    draft.chooseSettings('standard');
    expect(totalOf(draft.staged)).toBe(25);
    expect(draft.cut).toMatchObject({ tabSize: 0.1, jitter: 0.15, cornerJitter: 0.15 });
  });

  it('says what a room lacks, and nothing once it can be made', () => {
    const { draft } = fakeDraft([picture({ picture: undefined })]);
    const why = () => {
      const block = draft.blockedBy();

      return typeof block === 'object' ? block.why : block;
    };

    expect(why()).toMatch(/picture/);
    expect(draft.blockedBy(true)).toBe('reading');

    draft.staged = [picture({ pieceTarget: 2 })];
    expect(why()).toMatch(/at least 3/);

    draft.staged = [picture({ pieceTarget: 70_000 })];
    expect(why()).toMatch(/65,535/);

    draft.staged = [picture()];
    expect(why()).toBeUndefined();
  });

  it('wants a back for one of the pictures once pieces flip', () => {
    const { draft } = fakeDraft();

    draft.choose('flipping', true);
    expect(draft.blockedBy()).toEqual({
      why: 'jiggie.fun wants a back of the same size for every picture. Add those, or turn off flipping.',
    });

    draft.staged = [picture(), picture({ picture: 'two' }), picture({ picture: 'three' })];
    expect(draft.blockedBy()).toBeUndefined();
  });

  it('shows a drawing of its own as the example, until a picture is added', () => {
    const { draft } = fakeDraft([picture({ picture: undefined })]);

    expect(draft.example(0).picture).toBe('example.webp');
    expect(draft.puzzles()[0].picture).toBeUndefined();

    draft.staged = [picture()];
    expect(draft.example(0).picture).toBe('one');
  });

  it('keeps a room private for who made the last one so', () => {
    keepLastRoom({ choices: { listable: false, rotation: true }, pieces: 60 });
    expect(fakeDraft().draft.isOn('listable')).toBe(false);

    keepLastRoom({ choices: { listable: true }, pieces: 60 });
    expect(fakeDraft().draft.isOn('listable')).toBe(true);
  });

  it('makes no room of the two cells that three pieces can turn into', async () => {
    const { draft, asked } = fakeDraft([picture({ width: 333, height: 777, pieceTarget: 3, voronoi: true })]);

    draft.shownPuzzles = () => [{ ...defaultPuzzle, rows: 1, cols: 2 }];
    draft.puzzles = draft.shownPuzzles;

    expect(draft.blockedBy()).toEqual({ why: 'A room needs at least 3 pieces.' });
    expect(await draft.create()).toEqual({ failure: 'A room needs at least 3 pieces.' });
    expect(asked).toEqual([]);
  });

  it('starts as the last room was, or as usual when asked', () => {
    keepLastRoom({ choices: { listable: true, rotation: true, sticky: true }, tags: ['cats'], pieces: 60 });

    const { draft } = fakeDraft();

    expect(draft).toMatchObject({ rotation: true, tags: ['cats'], shownSettings: 'last' });
    expect(draft.isOn('sticky')).toBe(true);

    draft.chooseSettings('standard');
    expect(draft).toMatchObject({ rotation: false, tags: [], shownSettings: undefined });
    expect(draft.offeredSettings).toEqual(['last']);
  });

  it('keeps the settings of a room that was made, and is empty after it', async () => {
    keepUnmadeRoom({ pieces: 30 });

    const fake = fakeDraft();

    fake.draft.name = 'Lake';
    fake.draft.choose('nostack', true);
    fake.draft.layWith(scriptedAs('edges'));

    const fields = await sentFor(fake);

    expect(fields).toMatchObject({ name: 'Lake', nostack: 'yes' });
    expect(lastRoom()).toMatchObject({ choices: { nostack: true }, scripted: expect.anything() });
    expect(unmadeRoom()).toBeUndefined();
    expect(fake.draft).toMatchObject({ name: '', isStarted: false, isScripted: true });
    expect(fake.draft.staged[0].picture).toBeUndefined();
  });

  it('gives all puzzles the pieces that are chosen for all', () => {
    const { draft } = fakeDraft([picture({ voronoi: true }), picture()]);

    draft.choose('voronoi', false);
    expect(draft.shownPuzzles().some(({ cells }) => cells)).toBe(false);
  });

  it('colors the name of a room for one player without its word', async () => {
    const fake = fakeDraft();

    Object.assign(fake.draft, { name: 'Lake', titleSuffix: '?violet', solo: true });

    const room = soloRoomOf(await sentFor(fake), { id: 'solo~1', madeAt: 1, pictures: ['a.png'] }, () => 0.5);

    expect(listingOf(room)).toMatchObject({ name: 'Lake', hasRainbowTitle: true });
    expect(JSON.stringify(room)).not.toContain('violet');
  });

  it('takes up a copied room in the place of what stood in it, with its rows and columns', async () => {
    keepUnmadeRoom({ pieces: 30 });

    const { draft } = fakeDraft();
    const set = (image: string, rows: number, cols: number) => ({ image, rows, cols });

    draft.copied = {
      room: {
        name: 'Tea',
        rotation: 'free',
        sets: [set('a.png', 2, 12), set('b.png', 9, 11)],
      } as unknown as ReaggieRoomFacts,
      pictures: ['a.png', 'b.png'].map((image, at) => ({ image, file: new File(['x'], `${at + 1}.png`) })),
    };

    const paste = draft.paste();

    await paste?.(async files => {
      draft.staged = files.map(({ name }) => picture({ name, picture: `held-${name}`, pieceTarget: 0 }));
    });

    expect(draft).toMatchObject({ name: 'Tea', rotation: true });
    expect(draft.puzzles().map(({ rows, cols }) => [rows, cols])).toEqual([
      [2, 12],
      [9, 11],
    ]);
    expect(draft.paste()).toBeUndefined();
    expect(unmadeRoom()).toBeUndefined();
  });
});
