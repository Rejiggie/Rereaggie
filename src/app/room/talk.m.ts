import {
  ChatLine,
  ChatVersion,
  EditEvent,
  RoomMember,
  VoteEvent,
  WhisperLine,
} from 'rejiggie-client/shapes/hub.s';
import { playerIdOf } from '../transport/replica.m';

export interface ReaggieChat {
  id: number;
  name: string;
  color: string;
  message: string;
  ts?: number;
  mid?: number;
  editable?: boolean;
  history?: { message: string; ts: number }[];
  editedAt?: number;
}

export const systemId = 'system';

const systemName = 'System';

export const maxLine = 300;

export const maxRows = 4;

/** A line of a player carries a time or a number, whatever name they chose. */
export function isOfServer({ name, mid, ts }: { name?: unknown; mid?: unknown; ts?: unknown }): boolean {
  return name === systemName && mid === undefined && ts === undefined;
}

/** The key of the room after it was made public or private, which their server tells in words only. */
const keyAfter: ReadonlyMap<unknown, string | null> = new Map([
  ['This room is now public', ''],
  ['This room is now private', null],
]);

export function newKeyIn(chat: Readonly<Record<string, unknown>>): string | null | undefined {
  return isOfServer(chat) ? keyAfter.get(chat['message']) : undefined;
}

const keptLines = 5000;
const linesAskedAgain = 200;

export type Said =
  | { kind: 'line'; line: ChatLine }
  | { kind: 'edit'; edit: EditEvent }
  | { kind: 'whisper'; line: WhisperLine }
  | { kind: 'vote'; vote: VoteEvent }
  | { kind: 'scores'; scores: { name: string; points: number }[] }
  | { kind: 'nothing' };

interface Logged {
  mid: number;
  line: ChatLine;
}

const nothing: Said = { kind: 'nothing' };

const unsavedMark = '🔕 ';

export class ReaggieTalk {
  private _logged: Logged[] = [];

  private _cleared = -1;
  private _unlogged = -1;

  private _replay?: Map<number, ReaggieChat>;

  private _whispers: { to: string; text: string }[] = [];
  private _leaderboards = 0;
  private _startedPoll?: string;
  private readonly _leftOut = new Set<string>();

  constructor(private readonly _nextSequence: () => number) {}

  private get _firstAskedAgain(): Logged | undefined {
    return this._logged.at(-linesAskedAgain) ?? this._logged[0];
  }

  get since(): number {
    const first = this._firstAskedAgain;

    return first ? Date.parse(first.line.atUtc) - 1 : 0;
  }

  get lines(): ChatLine[] {
    return this._logged.filter(({ mid }) => mid > this._cleared).map(({ line }) => line);
  }

  clear(): number[] {
    const gone = this.lines.map(line => line.sequence);

    this._cleared = this._logged.at(-1)?.mid ?? this._cleared;

    return [...gone, ...Array.from({ length: -1 - this._unlogged }, (_, at) => -1 - at)];
  }

  forget() {
    this._logged = [];
    this._cleared = -1;
    this._whispers = [];
    this._leaderboards = 0;
    this._startedPoll = undefined;
    this._replay = undefined;
    this._leftOut.clear();
  }

  startReplay() {
    this._replay = new Map();
    this._leaderboards = 0;
  }

  settle(me: string) {
    const replay = this._replay;

    this._replay = undefined;

    if (!replay) return;

    const held = new Map(this._logged.map(entry => [entry.mid, entry.line.sequence]));
    const first = this._firstAskedAgain?.mid ?? 0;
    const notAsked = this._logged.filter(({ mid }) => mid < first && !replay.has(mid));

    const told = [...replay].map(([mid, chat]) => {
      const sequence = held.get(mid) ?? this._nextSequence();
      const sender = chat.editable ? me : `was:${mid}:${chat.name}`;

      return { mid, line: { ...lineOf(chat, sequence, sender), ...versionsOf(chat, sequence) } };
    });
    this._logged = [...notAsked, ...told].sort((a, b) => a.mid - b.mid);
    this.trim();
  }

  whispered(to: string, text: string) {
    this._whispers = [...this._whispers, { to, text }].slice(-20);
  }

  forgetGone(present: readonly RoomMember[]) {
    this._whispers = this._whispers.filter(({ to }) => present.some(member => member.id === to));
  }

  leaveOut(...lines: readonly string[]) {
    for (const line of lines) this._leftOut.add(line);
  }

  expectScores() {
    this._leaderboards++;
  }

  said(chat: ReaggieChat, me: string, members: readonly RoomMember[]): Said {
    if (chat.mid !== undefined) {
      if (this._replay) {
        this._replay.set(chat.mid, chat);
        return nothing;
      }

      return this.log(chat.mid, lineOf(chat, this._nextSequence(), playerIdOf(chat.id)));
    }

    if (chat.ts !== undefined)
      return { kind: 'line', line: lineOf(chat, this._nextSequence(), playerIdOf(chat.id)) };

    if (isOfServer(chat)) return this.systemSaid(chat, me, members);

    return this.whisperOf(chat, me, members) ?? this.unlogged(chat, playerIdOf(chat.id));
  }

  noticed(message: string): Said {
    return this.unlogged({ id: 0, name: systemName, color: '', message }, systemId);
  }

  burst(userId: number, name: string, color: string, emotes: readonly string[]): ChatLine {
    const message = emotes.join(' ');

    return lineOf({ id: userId, name, color, message }, this._unlogged--, playerIdOf(userId));
  }

  edited(mid: number, message: string, editedAt: number): EditEvent | undefined {
    const entry = this._logged.find(held => held.mid === mid);

    if (!entry) return undefined;

    const { line } = entry;
    const version: ChatVersion = {
      sequence: this._nextSequence(),
      text: message,
      atUtc: new Date(editedAt).toISOString(),
    };
    const first: ChatVersion = { sequence: line.sequence, text: line.text, atUtc: line.atUtc };

    entry.line = { ...line, text: message, versions: [...(line.versions ?? [first]), version] };

    return { type: 'Edit', sender: line.sender, line: line.sequence, ...version };
  }

  deleted(mids: readonly number[]): number[] {
    const gone = this._logged.filter(entry => mids.includes(entry.mid)).map(entry => entry.line.sequence);

    this._logged = this._logged.filter(entry => !mids.includes(entry.mid));

    return gone;
  }

  midOf(sequence: number): number | undefined {
    return this._logged.find(entry => entry.line.sequence === sequence)?.mid;
  }

  lastMidOf(sender: string): number | undefined {
    return this._logged.filter(entry => entry.line.sender === sender).at(-1)?.mid;
  }

  private log(mid: number, line: ChatLine): Said {
    this._logged = [...this._logged, { mid, line }];
    this.trim();

    return { kind: 'line', line };
  }

  private trim() {
    this._logged = this._logged.slice(-keptLines);
  }

  private unlogged(chat: ReaggieChat, sender: string): Said {
    const line = lineOf(chat, this._unlogged--, sender);

    return {
      kind: 'line',
      line: chat.name.startsWith(unsavedMark)
        ? { ...line, name: chat.name.slice(unsavedMark.length), unsaved: true }
        : line,
    };
  }

  private systemSaid(chat: ReaggieChat, me: string, members: readonly RoomMember[]): Said {
    if (this._leftOut.has(chat.message)) return nothing;

    // Their server says it again to whoever comes back while the poll runs.
    if (chat.message.startsWith('A poll has started!')) {
      if (chat.message === this._startedPoll) return nothing;

      this._startedPoll = chat.message;
    } else if (chat.message.startsWith('Here are the results!')) this._startedPoll = undefined;

    if (this._leaderboards && chat.message.startsWith('Leaderboard:')) {
      this._leaderboards--;

      return { kind: 'scores', scores: scoresOf(chat.message) };
    }

    const vote = /^(.+) voted to kick (.+) \((\d+)\/(\d+)\)$/s.exec(chat.message);

    if (!vote) return this.unlogged(chat, systemId);

    const [, voter, target, count, needed] = vote;

    return {
      kind: 'vote',
      vote: {
        type: 'Vote',
        sender: systemId,
        voterId: playerIdOf(chat.id),
        voter,
        target,
        targetId: members.find(member => member.name === target)?.id ?? '',
        count: Number(count),
        needed: Number(needed),
      },
    };
  }

  private whisperOf(chat: ReaggieChat, me: string, members: readonly RoomMember[]): Said | undefined {
    const sender = playerIdOf(chat.id);
    const from = /^\(whisper\) (.*)$/s.exec(chat.name);

    if (from && sender !== me)
      return {
        kind: 'whisper',
        line: {
          ...lineOf({ ...chat, name: from[1] }, this._nextSequence(), sender),
          to: me,
          outgoing: false,
        },
      };

    const echo = /^(.*) \(to (.*)\)$/s.exec(chat.name);

    if (!echo || sender !== me) return undefined;

    const sent = this._whispers.findIndex(whisper => whisper.text === chat.message);
    const to =
      sent >= 0 ? this._whispers.splice(sent, 1)[0].to : members.find(member => member.name === echo[2])?.id;

    if (!to) return undefined;

    return {
      kind: 'whisper',
      line: { ...lineOf({ ...chat, name: echo[1] }, this._nextSequence(), me), to, outgoing: true },
    };
  }
}

function lineOf(chat: ReaggieChat, sequence: number, sender: string): ChatLine {
  return {
    sequence,
    sender,
    name: chat.name,
    color: chat.color,
    text: chat.message,
    atUtc: new Date(chat.ts ?? Date.now()).toISOString(),
  };
}

function versionsOf(chat: ReaggieChat, sequence: number): Pick<ChatLine, 'versions'> {
  if (!chat.history?.length) return {};

  const texts = [...chat.history, { message: chat.message, ts: chat.editedAt ?? chat.ts ?? Date.now() }];

  return {
    versions: texts.map(({ message, ts }, at) => ({
      sequence: sequence + at / texts.length,
      text: message,
      atUtc: new Date(ts).toISOString(),
    })),
  };
}

function scoresOf(text: string): { name: string; points: number }[] {
  return [...text.matchAll(/^\d+\. (.*) \((\d+) pts\.\)$/gm)].map(([, name, points]) => ({
    name,
    points: Number(points),
  }));
}

export function linesFor(text: string, longest = maxLine, rows = maxRows): string[] {
  const lines: string[] = [];
  const mostOf = (of: string) => Math.min(longest, of.split('\n').slice(0, rows).join('\n').length);
  let rest = text.trim();

  while (rest.length > mostOf(rest)) {
    const end = cutOf(rest, mostOf(rest));

    lines.push(rest.slice(0, end).trimEnd());
    rest = rest.slice(end).trimStart();
  }

  return rest ? [...lines, rest] : lines;
}

/** No part begins with a slash, which their server reads as a command. */
function cutOf(text: string, longest: number): number {
  const mayEnd = (end: number) => !/^\s*\//.test(text.slice(end));

  if (text[longest] === '\n')
    for (let row = longest; row > 0; row = text.lastIndexOf('\n', row - 1)) if (mayEnd(row)) return row;

  let space = text.lastIndexOf(' ', longest);

  while (space > longest / 2 && !mayEnd(space)) space = text.lastIndexOf(' ', space - 1);

  if (space > longest / 2) return space;

  let end = longest;

  while (end > 1 && !mayEnd(end)) end--;

  return end > 1 ? end : longest;
}

export function rankingOf(ranking: unknown): { name: string; points: number }[] {
  const rows: unknown[] = Array.isArray(ranking) ? ranking : [];

  return rows
    .filter((row): row is [unknown, unknown] => Array.isArray(row))
    .map(([name, points]) => ({ name: String(name), points: Number(points) || 0 }));
}
