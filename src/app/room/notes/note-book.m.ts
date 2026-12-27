import { BoardNote, Region, noteCommand } from '../board-things.m';

export type NoteShape = Omit<BoardNote, 'id'>;

export interface HeldNote extends NoteShape {
  key: string;
}

interface Change {
  want?: NoteShape;
  asked?: NoteShape;
  held?: number;
}

export const letterHeight = 24;

const letterWidth = 0.6 * letterHeight;
const linesInHeight = 3;
const lettersInWidth = 8;

const told = 'note-';

const whole = (region: Region) => region.flat().map(Math.trunc).join(' ');

const isSame = (a: NoteShape, b: NoteShape) =>
  a.text === b.text && a.color === b.color && whole(a.region) === whole(b.region);

export const scaleFor = (width: number, height: number) =>
  Math.max(
    1,
    Math.round(Math.min(height / (linesInHeight * letterHeight), width / (lettersInWidth * letterWidth))),
  );

export const clearNotesCommand = '/clearallnotes';

const deleteCommand = (id: number) => `/delnote ${id}`;

/** The notes of a room under keys that stay the same when a change gives a note another number. */
export class NoteBook {
  private _notes: readonly BoardNote[] = [];
  private readonly _keys = new Map<number, string>();
  private readonly _heard = new Map<number, NoteShape>();
  private readonly _changes = new Map<string, Change>();
  private readonly _leaving = new Set<number>();

  get notes(): HeldNote[] {
    const kept = this._notes.flatMap(({ id, ...note }) => {
      const key = this.keyOf(id);

      return this._leaving.has(id) ? [] : [{ ...(this._changes.get(key)?.want ?? note), key }];
    });
    const drafts = [...this._changes].flatMap(([key, { want, held }]) =>
      want && !this._notes.some(({ id }) => id === held) ? [{ ...want, key }] : [],
    );

    return [...kept, ...drafts];
  }

  find(key: string): HeldNote | undefined {
    return this.notes.find(note => note.key === key);
  }

  hear(notes: readonly BoardNote[]): string[] {
    const known = new Set(this._notes.map(({ id }) => id));
    const commands: string[] = [];

    this._notes = notes;
    this.unkeyRenumbered();

    for (const [key, change] of [...this._changes]) {
      const { asked, held } = change;
      const made =
        asked &&
        notes.find(
          note =>
            !known.has(note.id) &&
            (this._keys.get(note.id) ?? key) === key &&
            note.color === asked.color &&
            whole(note.region) === whole(asked.region),
        );

      if (made) {
        this._keys.set(made.id, key);
        change.held = made.id;
        change.asked = undefined;

        if (held !== undefined) commands.push(...this.drop(held));
        if (!change.want) commands.push(...this.drop(made.id));
        if (!change.want || isSame(change.want, asked)) this._changes.delete(key);
        else commands.push(...this.ask(change));
      } else if (!asked && held !== undefined && !notes.some(({ id }) => id === held)) {
        this._changes.delete(key);
      }
    }

    return commands;
  }

  change(key: string, want: NoteShape): string[] {
    const change = this._changes.get(key) ?? { held: this.idOf(key) };

    change.want = want;
    this._changes.set(key, change);

    return this.ask(change);
  }

  remove(key: string): string[] {
    const change = this._changes.get(key);
    const held = change ? change.held : this.idOf(key);

    if (change?.asked) change.want = undefined;
    else this._changes.delete(key);

    return held === undefined ? [] : this.drop(held);
  }

  forget() {
    this._notes = [];
    this._changes.clear();
    this._leaving.clear();
  }

  leave() {
    this.forget();
    this._keys.clear();
    this._heard.clear();
  }

  /** A note never changes under its number, but a restarted room gives numbers it gave before. */
  private unkeyRenumbered() {
    for (const note of this._notes) {
      const before = this._heard.get(note.id);

      if (before && !isSame(before, note)) this._keys.delete(note.id);
      this._heard.set(note.id, note);
    }
  }

  private ask(change: Change): string[] {
    const { want, asked } = change;

    if (!want || asked) return [];

    change.asked = want;

    return [noteCommand(want)];
  }

  private drop(id: number): string[] {
    if (this._leaving.has(id) || !this._notes.some(note => note.id === id)) return [];

    this._leaving.add(id);

    return [deleteCommand(id)];
  }

  private keyOf(id: number): string {
    return this._keys.get(id) ?? `${told}${id}`;
  }

  private idOf(key: string): number | undefined {
    return this._notes.find(({ id }) => this.keyOf(id) === key)?.id;
  }
}
