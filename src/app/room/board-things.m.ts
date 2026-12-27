import { ReaggieText } from '../transport/family.s';
import { maxLine } from './talk.m';

export type Region = readonly [readonly [number, number], readonly [number, number]];

export interface BoardNote {
  id: number;
  text: string;
  color: string;
  align: string;
  region: Region;
  scale?: number;
}

export interface PollZone {
  label: string;
  region: Region;
}

export interface PollKitten {
  x: number;
  y: number;
}

export const pollOpcode = { move: 0x41, hold: 0x42, release: 0x43, list: 0x88 } as const;

export const noteColor = '#ffffff';
/** Their server refuses a note without a text, so a zero-width space stands for none. */
const noText = '\u200b';
export const mostAnswers = 8;

const zoneTints = ['red', 'green', 'blue', 'yellow', 'fuchsia', 'cyan', 'orange', 'violet'].map(
  color => `var(--p-${color}-400)`,
);

/** In the order of the colors on their page. */
export function zoneTint(at: number): string {
  return zoneTints[at % zoneTints.length];
}

export function notesOf(message: ReaggieText): BoardNote[] {
  const notes = Array.isArray(message['notes']) ? (message['notes'] as Partial<BoardNote>[]) : [];

  return notes.flatMap(note =>
    typeof note.id === 'number' && isRegion(note.region)
      ? [
          {
            id: note.id,
            text: String(note.text ?? '').replace(noText, ''),
            color: /^#[0-9a-f]{6}$/i.test(note.color ?? '') ? (note.color as string) : noteColor,
            align: note.align === 'left' || note.align === 'right' ? note.align : 'center',
            region: note.region,
            scale: Number(note.scale) || 1,
          },
        ]
      : [],
  );
}

export function noteIn(command: string): Omit<BoardNote, 'id'> | undefined {
  const [, corners, words] = /^\/addnote ((?:-?\d+ ){4})(.+)$/.exec(command) ?? [];

  if (!words) return undefined;

  const [ax, ay, bx, by] = corners.trim().split(' ').map(Number);
  const [text, color, align, scale] = words.split(';');
  const region: Region = [
    [ax, ay],
    [bx, by],
  ];
  const [{ id: _, ...note }] = notesOf({ notes: [{ id: 0, text, color, align, region, scale }] });

  return note;
}

export function zonesOf(message: ReaggieText): PollZone[] {
  const zones = Array.isArray(message['zones']) ? (message['zones'] as unknown[]) : [];

  return zones.flatMap(zone => {
    const [label, region] = Array.isArray(zone) ? (zone as [unknown, unknown]) : [];

    return isRegion(region) ? [{ label: String(label), region }] : [];
  });
}

function isRegion(value: unknown): value is Region {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    value.every(corner => Array.isArray(corner) && corner.length === 2 && corner.every(Number.isFinite))
  );
}

export function kittensOf(view: DataView): PollKitten[] {
  return Array.from({ length: Math.floor((view.byteLength - 1) / 8) }, (_, at) => ({
    x: view.getFloat32(1 + at * 8, true),
    y: view.getFloat32(5 + at * 8, true),
  }));
}

export function readKitten(view: DataView): { at: number } & PollKitten {
  return { at: view.getUint8(1), x: view.getFloat32(2, true), y: view.getFloat32(6, true) };
}

export function encodeKitten(at: number, x: number, y: number): ArrayBuffer {
  const view = new DataView(new ArrayBuffer(10));

  view.setUint8(0, pollOpcode.move);
  view.setUint8(1, at);
  view.setFloat32(2, x, true);
  view.setFloat32(6, y, true);

  return view.buffer;
}

export function encodeKittenHold(at: number, held: boolean): ArrayBuffer {
  return new Uint8Array([held ? pollOpcode.hold : pollOpcode.release, at]).buffer;
}

export function votesIn({ region: [[ax, ay], [bx, by]] }: PollZone, kittens: readonly PollKitten[]): number {
  const [left, right] = ax < bx ? [ax, bx] : [bx, ax];
  const [top, bottom] = ay < by ? [ay, by] : [by, ay];

  return kittens.filter(({ x, y }) => x >= left && x <= right && y >= top && y <= bottom).length;
}

export function noteCommand({ text, color, align, region, scale = 1 }: Omit<BoardNote, 'id'>): string {
  const corners = region.flat().map(Math.trunc).join(' ');

  return `/addnote ${corners} ${plain(text) || noText};${color};${align};${scale}`;
}

export function pollCommands(
  question: string,
  answers: readonly string[],
  regions: readonly Region[],
): string[] {
  return [
    `/startpoll ${plain(question)};${pollAnswers(answers).join(';')}`,
    ...regions.map(region => ['/setupZone', ...region.flat().map(Math.trunc)].join(' ')),
  ];
}

export function pollAnswers(answers: readonly string[]): string[] {
  return answers.map(plain).filter(Boolean).slice(0, mostAnswers);
}

export function pollFits(question: string, answers: readonly string[]): boolean {
  return pollCommands(question, answers, [])[0].length <= maxLine;
}

function plain(text: string): string {
  return text.replace(/[;\n]+/g, ' ').trim();
}

export const isRareMeow = (chance = Math.random()): boolean => chance < 0.01;
