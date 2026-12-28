import { helperHeight } from 'rejiggie-client/helper/helper.m';
import { HelperState } from 'rejiggie-client/shapes/hub.s';
import { encodeRevert, withMoment } from '../../app/room/past.m';
import {
  encodeKitten,
  kittensOf,
  noteCommand,
  noteIn,
  notesOf,
  pollCommands,
  pollFits,
  readKitten,
  votesIn,
  zonesOf,
} from '../../app/room/board-things.m';
import { mascotFamily } from '../../app/room/mascot-family';
import { encodeMascotAt, readMascot } from '../../app/room/mascot.m';
import { answerIn, fetchedIn, jukeboxOf, songFileOf, withNews } from '../../app/room/playlist.m';
import { flagsFrom, rulesOf } from '../../app/room/rules.m';

const song = (id: string, more = {}) => ({
  id,
  title: id,
  channel: 'Tea',
  skip: false,
  playcount: 0,
  ...more,
});

describe("a Reaggie room's jukebox", () => {
  it('plays one song and lets the others wait, the skipped ones apart', () => {
    const jukebox = jukeboxOf({
      playlist: [song('a'), song('b'), song('c', { skip: true }), song('d', { playcount: 1 })],
      currentlyPlaying: 'a',
      timeStarted: 1000,
      minPrice: 5,
    });

    expect(jukebox).toMatchObject({ playing: { id: 0, addedByName: '' }, price: 6 });
    expect(jukebox.startedAtUtc).toBe('1970-01-01T00:00:01.000Z');
    expect(jukebox.queue.map(({ id }) => id)).toEqual([1]);
    expect(jukebox.removed.map(({ id }) => id)).toEqual([2]);
    expect(jukebox.again?.map(({ id, place }) => [id, place])).toEqual([[3, 4]]);
  });

  it('tells an answer about a song from any other line', () => {
    expect(answerIn('Enqueued: Tea for two')).toBe('paid');
    expect(answerIn('Video too short\n')).toBe('short');
    expect(answerIn('Minimum offer for jamming is 12 points.\n')).toBe('price');
    expect(answerIn('You are posting too fast!')).toBeUndefined();
  });

  it('reads how far a song is from the page their server sends for it', () => {
    expect(fetchedIn('<label>Downloading song...</label>\n<progress max="100" value="60"></progress>')).toBe(
      60,
    );
    expect(fetchedIn('<b>something else</b>')).toBe(0);
  });

  it('keeps what a message leaves out, and is silent when told to stop', () => {
    const held = withNews({}, { playlist: [song('a')], currentlyPlaying: 'a', timeStarted: 5, minPrice: 7 });

    expect(withNews(held, { minPrice: 8 })).toMatchObject({ currentlyPlaying: 'a', minPrice: 8 });
    expect(jukeboxOf(withNews(held, { stop: true })).playing).toBeNull();
  });

  it("names a song's file, and none that is no song's", () => {
    const held = { playlist: [song('a', { ext: 'm4a' })], currentlyPlaying: 'b', ext: 'webm' };

    expect(songFileOf(held, 'a')).toBe('a.m4a');
    expect(songFileOf(held, 'b')).toBe('b.webm');
    expect(songFileOf(held, '../x')).toBeUndefined();
  });
});

describe("a Reaggie room's mascot", () => {
  const told = (action: number, id: number, tail: number[] = []) =>
    readMascot(new DataView(new Uint8Array([0xaa, 0, action, id, 0, ...tail]).buffer));

  it('reads what the room says of her', () => {
    expect(told(4, 3)).toEqual({ kind: 'mine', id: 3 });
    expect(told(1, 3)).toEqual({ kind: 'gone', id: 3 });
    expect(told(2, 3, [...Buffer.from('push'), 0, 2])).toEqual({
      kind: 'mood',
      id: 3,
      mood: 'push',
      dir: 'left',
    });

    const place = new DataView(new ArrayBuffer(8));

    place.setFloat32(0, 12, true);
    place.setFloat32(4, 34, true);
    expect(told(3, 3, [...new Uint8Array(place.buffer)])).toMatchObject({ kind: 'at', x: 12, y: 34 });
  });

  it("leaves the board's other creatures alone", () => {
    expect(readMascot(new DataView(new Uint8Array([0xaa, 1, 0, 1, 0]).buffer))).toBeUndefined();
  });

  it('stands with her middle where Reaggie has her, and is put back there', () => {
    const told: HelperState[] = [];
    const sent: unknown[] = [];
    const same = (x: number, y: number) => ({ x, y });
    const family = mascotFamily({
      me: 1,
      ready: true,
      replica: { toBoard: same, toRoom: same },
      tell: (_event: string, helper: HelperState) => told.push(helper),
      send: (message: unknown) => sent.push(message),
    } as unknown as Parameters<typeof mascotFamily>[0]);
    const say = (message: ArrayBuffer) => family.opcodes?.[0xaa]?.(new DataView(message));
    const place = new DataView(new ArrayBuffer(13));

    [0xaa, 0, 3, 3].forEach((byte, at) => place.setUint8(at, byte));
    place.setFloat32(5, 400, true);
    place.setFloat32(9, 300, true);
    say(new Uint8Array([0xaa, 0, 0, 3, 0]).buffer);
    say(place.buffer);
    expect(told.at(-1)).toMatchObject({ id: 3, x: 400, y: 300 + (helperHeight * 0.75) / 2 });

    family.sends?.holdHelper?.(3, 400, 300 + (helperHeight * 0.75) / 2);
    expect(sent).toEqual([encodeMascotAt(0xab, 3, 400, 300)]);
  });

  it('is moved with eleven bytes', () => {
    expect(encodeMascotAt(0xac, 1, 2, 3).byteLength).toBe(11);
  });
});

describe("a Reaggie room's notes and polls", () => {
  const region = [
    [10, 10],
    [0, 0],
  ] as const;

  it('reads notes and leaves out what has no place', () => {
    expect(notesOf({ notes: [{ id: 1, text: 'hi', color: 'url(x)', region }, { id: 2 }] })).toEqual([
      { id: 1, text: 'hi', color: '#ffffff', align: 'center', region, scale: 1 },
    ]);
  });

  it('counts the kittens in an answer, whichever way it was drawn', () => {
    const [zone] = zonesOf({ zones: [['yes', region]] });

    expect(
      votesIn(zone, [
        { x: 5, y: 5 },
        { x: 11, y: 5 },
      ]),
    ).toBe(1);
  });

  it('reads the kittens it sends', () => {
    expect(readKitten(new DataView(encodeKitten(3, 1, 2)))).toEqual({ at: 3, x: 1, y: 2 });
    expect(kittensOf(new DataView(new ArrayBuffer(17)))).toHaveLength(2);
  });

  it('writes a note without a text so that their chat and their notes keep it', () => {
    const note = { text: '', color: '#ffffff', align: 'center', region, scale: 2 };
    const line = noteCommand(note);
    const args = line
      .slice(0, 300)
      .split('\n')
      .slice(0, 4)
      .join('\n')
      .split(' ')
      .map(part => part.trim())
      .slice(1);
    const match = args
      .join(' ')
      .match(/^(-?\d+(\.\d+)?)\s+(-?\d+(\.\d+)?)\s+(-?\d+(\.\d+)?)\s+(-?\d+(\.\d+)?)\s+(.+)$/);
    const [text] = match![9].split(';');

    expect(text).toBe('\u200b');
    expect(noteIn(line)).toEqual(note);
  });

  it('writes commands Reaggie can split', () => {
    const note = { text: 'a;b', color: '#ffffff', align: 'center', region, scale: 2 };

    expect(noteCommand(note)).toBe('/addnote 10 10 0 0 a b;#ffffff;center;2');
    expect(noteIn(noteCommand(note))).toEqual({ ...note, text: 'a b' });
    expect(noteIn('/addnote here')).toBeUndefined();
    expect(
      pollCommands(
        'Tea?',
        ['yes', ';', 'no'],
        [
          [
            [10.7, 20],
            [30, 40.2],
          ],
          region,
        ],
      ),
    ).toEqual(['/startpoll Tea?;yes;no', '/setupZone 10 20 30 40', '/setupZone 10 10 0 0']);
  });
});

describe('a poll', () => {
  it('starts only when all of it fits in one line of theirs', () => {
    expect(pollFits('q'.repeat(90), Array(8).fill('a'.repeat(30)))).toBe(false);
    expect(pollFits('q'.repeat(90), Array(8).fill('a'.repeat(20)))).toBe(true);
  });
});

describe("a Reaggie room's rules", () => {
  it('come back as the flags they were', () => {
    const flags = {
      hidePreview: true,
      nolockunlock: false,
      nomultiselect: true,
      norectselect: false,
      nostack: true,
      votekick: true,
      jigchan: false,
    };

    expect(flagsFrom(rulesOf(flags))).toEqual(flags);
  });
});

describe('the past of a room', () => {
  const group = { id: 7, ids: [3], indices: [0, 1], set: 1, x: 10.5, y: -4, rot: 3, f: true, locked: true };

  it('writes a board as Reaggie reads one back', () => {
    const view = new DataView(encodeRevert([group], false));

    expect(view.byteLength).toBe(3 + 16 + 2 + 4);
    expect([view.getUint8(0), view.getUint16(1, true), view.getUint16(3, true)]).toEqual([0xbb, 1, 7]);
    expect(view.getUint16(5, true)).toBe(3 | 4 | 8 | (1 << 8));
    expect([view.getFloat32(7, true), view.getFloat32(11, true)]).toEqual([10.5, -4]);
    expect([15, 17, 19, 21, 23].map(at => view.getUint16(at, true))).toEqual([1, 2, 3, 0, 1]);
    expect(encodeRevert([group], true).byteLength).toBe(view.byteLength + 8);
  });

  it('keeps a changed board only, and never more than its limit', () => {
    const board = (x: number) => ({ at: x, message: encodeRevert([{ ...group, x }], false) });

    expect(withMoment([board(1)], board(1))).toHaveLength(1);

    const past = Array.from({ length: 100 }, (_, x) => board(x)).reduce(
      (kept: ReturnType<typeof withMoment>, now) => withMoment(kept, now),
      [],
    );

    expect(past.length).toBeLessThanOrEqual(40);
    expect([past[0].at, past.at(-1)?.at]).toEqual([0, 99]);
  });
});
