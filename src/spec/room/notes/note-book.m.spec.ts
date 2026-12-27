import { BoardNote } from '../../../app/room/board-things.m';
import { NoteBook, NoteShape, scaleFor } from '../../../app/room/notes/note-book.m';

const shape = (part: Partial<NoteShape> = {}): NoteShape => ({
  text: 'edges',
  color: '#ff0000',
  align: 'left',
  region: [
    [10, 20],
    [110, 80],
  ],
  scale: 2,
  ...part,
});

const note = (id: number, part: Partial<NoteShape> = {}): BoardNote => ({ id, ...shape(part) });

describe('the notes of a room', () => {
  it('sends a drawn note, and keeps its key when the server numbers it', () => {
    const book = new NoteBook();

    expect(book.change('mine', shape())).toEqual(['/addnote 10 20 110 80 edges;#ff0000;left;2']);
    expect(book.hear([note(4)])).toEqual([]);
    expect(book.notes).toEqual([{ ...shape(), key: 'mine' }]);
  });

  it('sends a note without a text at once, and its text once their note has come', () => {
    const book = new NoteBook();

    expect(book.change('mine', shape({ text: '' }))).toEqual(['/addnote 10 20 110 80 \u200b;#ff0000;left;2']);
    expect(book.change('mine', shape())).toEqual([]);
    expect(book.hear([note(4, { text: '' })])).toEqual(['/addnote 10 20 110 80 edges;#ff0000;left;2']);
    expect(book.hear([note(4, { text: '' }), note(5)])).toEqual(['/delnote 4']);
    expect(book.notes).toEqual([{ ...shape(), key: 'mine' }]);
  });

  it('changes a note by adding the new one before the old one goes', () => {
    const book = new NoteBook();

    book.hear([note(4), note(5, { text: 'sky' })]);

    expect(book.change('note-4', shape({ color: '#00ff00' }))).toEqual([
      '/addnote 10 20 110 80 edges;#00ff00;left;2',
    ]);
    expect(book.notes.map(({ key, color }) => [key, color])).toEqual([
      ['note-4', '#00ff00'],
      ['note-5', '#ff0000'],
    ]);

    const both = [note(4), note(5, { text: 'sky' }), note(6, { color: '#00ff00' })];

    expect(book.hear(both)).toEqual(['/delnote 4']);
    expect(book.notes.map(({ key }) => key)).toEqual(['note-5', 'note-4']);
    expect(book.hear(both.slice(1))).toEqual([]);
    expect(book.notes.map(({ key }) => key)).toEqual(['note-5', 'note-4']);
  });

  it('sends what changed in the meantime once the change before it has come', () => {
    const book = new NoteBook();

    book.hear([note(1)]);
    book.change('note-1', shape({ text: 'one' }));

    expect(book.change('note-1', shape({ text: 'two' }))).toEqual([]);
    expect(book.hear([note(1), note(2, { text: 'one' })])).toEqual([
      '/delnote 1',
      '/addnote 10 20 110 80 two;#ff0000;left;2',
    ]);
    expect(book.hear([note(2, { text: 'one' }), note(3, { text: 'two' })])).toEqual(['/delnote 2']);
    expect(book.notes).toMatchObject([{ key: 'note-1', text: 'two' }]);
  });

  it('deletes a note, one on its way too', () => {
    const book = new NoteBook();

    book.hear([note(1)]);
    expect(book.remove('note-1')).toEqual(['/delnote 1']);
    expect(book.remove('note-1')).toEqual([]);
    expect(book.notes).toEqual([]);
    book.hear([]);

    book.change('mine', shape());
    expect(book.remove('mine')).toEqual([]);
    expect(book.notes).toEqual([]);
    expect(book.hear([note(2)])).toEqual(['/delnote 2']);
    expect(book.notes).toEqual([]);
  });

  it('lets go of a note that somebody else deleted', () => {
    const book = new NoteBook();

    book.hear([note(1)]);
    book.hear([]);

    expect(book.notes).toEqual([]);
  });

  it('knows its notes again after a new connection', () => {
    const book = new NoteBook();

    book.change('mine', shape());
    book.hear([note(4)]);
    book.forget();
    expect(book.notes).toEqual([]);

    book.hear([note(4)]);
    expect(book.notes).toMatchObject([{ key: 'mine' }]);
  });

  it.each([
    ['another color', { color: '#00ff00' }],
    ['what it was', {}],
  ])('shows a note once when a restarted room numbers it as before, sent again as %s', (_, part) => {
    const book = new NoteBook();

    book.change('mine', shape({ text: '' }));
    book.hear([note(0, { text: '' })]);
    book.change('mine', shape());
    book.hear([note(0, { text: '' }), note(1)]);
    book.hear([note(1)]);
    book.forget();
    book.change('mine', shape(part));
    book.hear([note(1, part)]);

    expect(book.notes).toEqual([{ ...shape(part), key: 'mine' }]);
    expect(book.change('mine', shape({ text: 'sky' }))).toHaveLength(1);
  });

  it('gives a number that a restarted room gives to somebody else no old key', () => {
    const book = new NoteBook();

    book.change('mine', shape());
    book.hear([note(0)]);
    book.forget();
    book.hear([note(0, { text: 'sky' })]);

    expect(book.notes).toEqual([{ ...shape({ text: 'sky' }), key: 'note-0' }]);
  });

  it('makes the letters of a note as big as its height and its width allow', () => {
    expect(scaleFor(2000, 720)).toBe(10);
    expect(scaleFor(576, 720)).toBe(5);
    expect(scaleFor(20, 20)).toBe(1);
  });
});
