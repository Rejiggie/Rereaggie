import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { setTimeout as pause } from 'node:timers/promises';
import { greeting, textFrame } from './frames.ts';
import type { Told } from './in-page.ts';

export interface Patience {
  first: number;
  after: number;
  empty: number;
}

export class OpenPages {
  private readonly _lines = new Set<Duplex>();
  private readonly _patience: Patience;
  private readonly _onNone: () => void;
  private readonly _asked = Promise.withResolvers<boolean>();
  private _next = Promise.withResolvers<boolean>();
  private _timer: NodeJS.Timeout;
  private _told: Told | undefined;

  constructor(patience: Patience, onNone: () => void) {
    this._patience = patience;
    this._onNone = onNone;
    this._timer = setTimeout(onNone, patience.first);
  }

  get count(): number {
    return this._lines.size;
  }

  isAskedFor(): Promise<boolean> {
    return this.inTime(this._asked.promise);
  }

  another(): Promise<boolean> {
    return this.inTime(this._next.promise);
  }

  ask() {
    this._asked.resolve(true);
  }

  add(request: IncomingMessage, line: Duplex) {
    clearTimeout(this._timer);
    this._lines.add(line);
    this._next.resolve(true);
    this._next = Promise.withResolvers();
    line.write(greeting(request));
    if (this._told) line.write(textFrame(JSON.stringify(this._told)));
    line.on('data', part => {
      if ((part[0] & 15) === 8) line.end();
    });
    line.on('close', () => this.remove(line));
  }

  expect() {
    if (this._lines.size) return;

    clearTimeout(this._timer);
    this._timer = setTimeout(this._onNone, this._patience.first);
  }

  tell(told: Told) {
    if ('news' in told) this._told = told;
    for (const line of this._lines) line.write(textFrame(JSON.stringify(told)));
  }

  stop() {
    clearTimeout(this._timer);
    this.ask();

    const lines = [...this._lines];

    this._lines.clear();
    for (const line of lines) line.destroy();
  }

  private inTime(promise: Promise<boolean>): Promise<boolean> {
    return Promise.race([promise, pause(this._patience.empty, false, { ref: false })]);
  }

  private remove(line: Duplex) {
    if (!this._lines.delete(line) || this._lines.size) return;

    this._timer = setTimeout(this._onNone, this._patience.after);
  }
}
