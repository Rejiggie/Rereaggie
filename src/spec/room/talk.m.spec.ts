import { memberOf } from '../../app/room/people.m';
import { ReaggieChat, ReaggieTalk, linesFor, systemId } from '../../app/room/talk.m';

const me = 'r1';
const members = [
  { id: 1, name: 'Juno', color: '#112233', isHost: ['RoomCreator'] },
  { id: 2, name: 'Vesper', color: '#445566' },
].map(user => memberOf(user));

const chat = (part: Partial<ReaggieChat>): ReaggieChat => ({
  id: 2,
  name: 'Vesper',
  color: '#445566',
  message: 'hi',
  ...part,
});

describe('ReaggieTalk', () => {
  let sequence: number;
  let talk: ReaggieTalk;

  beforeEach(() => {
    sequence = 0;
    talk = new ReaggieTalk(() => ++sequence);
  });

  it('says once that a poll has started, until it has ended', () => {
    const started = chat({
      id: -1,
      name: 'System',
      message: 'A poll has started! "Tea?" Move the kitties to vote!',
    });
    const results = chat({ id: -1, name: 'System', message: 'Here are the results!\nyes: 1 votes' });
    const kinds = [started, started, results, started].map(line => talk.said(line, me, members).kind);

    expect(kinds).toEqual(['line', 'nothing', 'line', 'line']);

    talk.forget();

    expect(talk.said(started, me, members).kind).toBe('line');
  });

  it('files an answer under who it went to, and not under one who left with the same words', () => {
    const later = [...members, memberOf({ id: 3, name: 'Hazel', color: '#778899' })];
    const echo = chat({ id: 1, name: 'Juno (to Hazel)', message: 'bye' });

    talk.whispered('r2', 'bye');
    talk.forgetGone(later.filter(({ id }) => id !== 'r2'));
    talk.whispered('r3', 'bye');

    expect(talk.said(echo, me, later)).toMatchObject({ kind: 'whisper', line: { to: 'r3', text: 'bye' } });
  });

  it('gives a logged line a sequence and finds its number by it', () => {
    const said = talk.said(chat({ mid: 7, ts: 1000 }), me, members);

    expect(said).toMatchObject({ kind: 'line', line: { sequence: 1, sender: 'r2', text: 'hi' } });
    expect(talk.midOf(1)).toBe(7);
    expect(talk.lastMidOf('r2')).toBe(7);
  });

  it('keeps the latest 5000 logged lines', () => {
    for (let mid = 0; mid <= 5000; mid++) talk.said(chat({ mid, ts: mid + 1 }), me, members);

    expect(talk.lines).toHaveLength(5000);
  });

  it('asks again for the last 200 lines only and keeps the older ones', () => {
    for (let mid = 0; mid < 300; mid++) talk.said(chat({ mid, ts: mid + 1 }), me, members);

    expect(talk.since).toBe(100);

    talk.startReplay();
    for (let mid = 100; mid <= 301; mid++)
      if (mid !== 150) talk.said(chat({ mid, ts: mid + 1 }), me, members);
    talk.settle(me);

    expect(talk.lines).toHaveLength(301);
    expect(talk.midOf(1)).toBe(0);
    expect(talk.lines.map(line => talk.midOf(line.sequence))).not.toContain(150);
  });

  it('reads the replayed log as one list, its own lines by what it may edit', () => {
    talk.startReplay();
    talk.said(chat({ id: 1, name: 'Juno', mid: 0, ts: 1000, editable: true }), me, members);
    talk.said(chat({ id: 1, mid: 1, ts: 2000 }), me, members);
    expect(talk.lines).toEqual([]);

    talk.settle(me);
    expect(talk.lines.map(line => line.sender)).toEqual(['r1', 'was:1:Vesper']);
    expect(talk.since).toBe(999);
  });

  it('tells two writers of one name apart in the log from before', () => {
    talk.startReplay();
    [3, 4, 5].forEach(mid => talk.said(chat({ id: 1, name: 'Anonymous', mid, ts: mid }), me, members));
    talk.settle(me);

    expect(talk.lines.map(line => talk.lastMidOf(line.sender))).toEqual([3, 4, 5]);
  });

  it('keeps the sequence of a line replayed again and drops one deleted meanwhile', () => {
    talk.said(chat({ mid: 0, ts: 1000 }), me, members);
    talk.said(chat({ mid: 1, ts: 2000 }), me, members);
    talk.startReplay();
    talk.said(chat({ id: 1, mid: 1, ts: 2000 }), me, members);
    talk.said(chat({ id: 1, mid: 2, ts: 3000 }), me, members);
    talk.settle(me);

    expect(talk.lines.map(line => line.sequence)).toEqual([2, 3]);
  });

  it('shows every text of an edited line, live and replayed', () => {
    talk.said(chat({ mid: 4, ts: 1000 }), me, members);

    const edit = talk.edited(4, 'hi all', 5000);

    expect(edit).toMatchObject({ line: 1, sequence: 2, text: 'hi all' });
    expect(talk.lines[0].versions?.map(version => version.text)).toEqual(['hi', 'hi all']);

    talk.startReplay();
    talk.said(
      chat({ mid: 4, ts: 1000, message: 'hi all', history: [{ message: 'hi', ts: 1000 }], editedAt: 5000 }),
      me,
      members,
    );
    talk.settle(me);

    const [line] = talk.lines;

    expect(line.versions?.map(version => version.text)).toEqual(['hi', 'hi all']);
    expect(line.versions?.[0].sequence).toBe(line.sequence);
    expect(line.versions?.[1].sequence).toBeLessThan(line.sequence + 1);
  });

  it('takes deleted lines out and says which', () => {
    talk.said(chat({ mid: 0, ts: 1000 }), me, members);
    talk.said(chat({ mid: 1, ts: 2000 }), me, members);

    expect(talk.deleted([1, 9])).toEqual([2]);
    expect(talk.lines).toHaveLength(1);
  });

  it('keeps what the room itself says off the log', () => {
    const said = talk.said(chat({ id: -1, name: 'System', message: 'Vesper was banned.' }), me, members);

    expect(said).toMatchObject({ kind: 'line', line: { sequence: -1, sender: systemId } });
    expect(talk.lines).toEqual([]);
  });

  it('marks a line said with /s, and keeps the name clean', () => {
    const said = talk.said(chat({ name: '🔕 Vesper', message: 'psst' }), me, members);

    expect(said).toMatchObject({ kind: 'line', line: { name: 'Vesper', text: 'psst', unsaved: true } });
    expect(talk.lines).toEqual([]);
  });

  it('reads a vote to kick', () => {
    const message = 'Vesper voted to kick Juno (1/2)';

    expect(talk.said(chat({ name: 'System', message }), me, members)).toMatchObject({
      kind: 'vote',
      vote: { voterId: 'r2', targetId: 'r1', count: 1, needed: 2 },
    });
  });

  it('reads the leaderboard as points only when it was asked for', () => {
    const board = chat({ name: 'System', message: 'Leaderboard:\n1. Juno (5 pts.)\n2. A. B (2 pts.)' });

    expect(talk.said(board, me, members).kind).toBe('line');
    talk.expectScores();
    expect(talk.said(board, me, members)).toEqual({
      kind: 'scores',
      scores: [
        { name: 'Juno', points: 5 },
        { name: 'A. B', points: 2 },
      ],
    });
    expect(talk.said(board, me, members).kind).toBe('line');
  });

  it('tells a whisper from its echo', () => {
    expect(talk.said(chat({ name: '(whisper) Vesper' }), me, members)).toMatchObject({
      kind: 'whisper',
      line: { sender: 'r2', name: 'Vesper', to: 'r1', outgoing: false },
    });

    talk.whispered('r9', 'psst');
    expect(talk.said(chat({ id: 1, name: 'Juno (to Vesper)', message: 'psst' }), me, members)).toMatchObject({
      kind: 'whisper',
      line: { sender: 'r1', name: 'Juno', to: 'r9', outgoing: true },
    });
    expect(talk.said(chat({ id: 1, name: 'Juno (to Vesper)', message: 'again' }), me, members)).toMatchObject(
      {
        line: { to: 'r2' },
      },
    );
  });
});

describe('linesFor', () => {
  it('cuts a long message at a space', () => {
    expect(linesFor('aaaa bbbb cccc', 10)).toEqual(['aaaa bbbb', 'cccc']);
    expect(linesFor('abcdefghijkl', 5)).toEqual(['abcde', 'fghij', 'kl']);
    expect(linesFor('  ')).toEqual([]);
  });

  it('cuts after four rows, blank ones included', () => {
    expect(linesFor('a\n\nb\nc\nd\n\ne')).toEqual(['a\n\nb\nc', 'd\n\ne']);
    expect(linesFor('a\nb\nc\nd')).toEqual(['a\nb\nc\nd']);
    expect(linesFor('a\nb\nc\n/d\n/e')).toEqual(['a\nb', 'c\n/d\n/e']);
    expect(linesFor('a\nb\nc\nd\ne', 270, Infinity)).toHaveLength(1);
  });

  it('begins no part with a slash, and loses nothing', () => {
    const texts = [
      'one\n/two\n/three\n/four\n/five\n/six',
      `${'word '.repeat(70)}\n\n/lock\n\n/del\n${'word '.repeat(70)}`,
      `${'word '.repeat(59)}/del deletes a room`,
      `${'word '.repeat(58)}/lock /del deletes a room`,
      `${'a'.repeat(300)}/del deletes a room`,
      `see https://example.test/${'path/'.repeat(80)}`,
    ];

    for (const text of texts) {
      const lines = linesFor(text);

      expect(
        lines.filter(line => line.startsWith('/') || line.length > 300 || line.split('\n').length > 4),
      ).toEqual([]);
      expect(lines.join('').replace(/\s/g, '')).toBe(text.replace(/\s/g, ''));
    }
  });
});

describe('clearing the chat', () => {
  it('takes away every line so far, also after the log is replayed', () => {
    let sequence = 0;
    const talk = new ReaggieTalk(() => ++sequence);

    talk.said(chat({ mid: 0, ts: 1000 }), me, members);
    talk.noticed('Only you see this');
    talk.said(chat({ mid: 1, ts: 2000 }), me, members);

    expect(talk.clear().sort((a, b) => a - b)).toEqual([-1, 1, 2]);
    expect(talk.lines).toEqual([]);

    talk.startReplay();
    talk.said(chat({ mid: 1, ts: 2000 }), me, members);
    talk.said(chat({ mid: 2, ts: 3000 }), me, members);
    talk.settle(me);

    expect(talk.lines).toHaveLength(1);
  });
});
