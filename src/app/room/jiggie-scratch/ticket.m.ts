import { faceArt } from 'rejiggie-client/scratch-card/card.m';
import { CardFace } from 'rejiggie-client/scratch-card/card.s';
import { recordOf } from 'rejiggie-client/stored/json.m';

export type TicketEnd = 'gold' | 'jackpot' | 'win' | 'draw' | 'lose' | 'emoji';

export interface Ticket {
  number: number;
  faces: readonly (CardFace | null)[];
  end?: TicketEnd;
}

export const ticketPrice = 5;

export const ticketFields = 6;

const faces: readonly CardFace[] = ['jig', 'cat', 'gold'];

const ends: readonly TicketEnd[] = ['gold', 'jackpot', 'win', 'draw', 'lose', 'emoji'];

export interface Prize {
  end: TicketEnd;
  faces: readonly CardFace[];
  points: number | 'all';
}

export const prizes: readonly Prize[] = [
  { end: 'gold', faces: ['gold'], points: 100 },
  { end: 'jackpot', faces: ['jig', 'jig', 'jig'], points: 100 },
  { end: 'win', faces: ['jig', 'jig', 'cat'], points: 10 },
  { end: 'draw', faces: ['jig', 'cat'], points: ticketPrice },
  { end: 'lose', faces: ['cat', 'cat', 'jig'], points: -10 },
  { end: 'emoji', faces: ['cat', 'cat', 'cat'], points: 'all' },
];

export function ticketAfter(held: Ticket | undefined, message: Record<string, unknown>): Ticket | undefined {
  const { status, choice, val } = message;

  if (status === 'start') {
    return { number: (held?.number ?? 0) + 1, faces: Array<null>(ticketFields).fill(null) };
  }

  if (!held || typeof choice !== 'number' || typeof val !== 'number') return held;

  return {
    ...held,
    faces: held.faces.map((face, at) => (at === choice ? (faces[val] ?? null) : face)),
    end: ends.find(end => end === status),
  };
}

export function isUnfinished(ticket: Ticket | undefined): ticket is Ticket {
  return !!ticket && !ticket.end;
}

export function readTicket(raw: unknown): Ticket | undefined {
  const { number, faces: held } = recordOf(raw);
  const isFace = (face: unknown) => face === null || faces.includes(face as CardFace);

  return typeof number === 'number' &&
    Array.isArray(held) &&
    held.length === ticketFields &&
    held.every(isFace)
    ? { number, faces: held as Ticket['faces'] }
    : undefined;
}

const goneLines = /^(No card to play|What a loser|Good try, loser)/;

export function isTicketGone(line: string): boolean {
  return goneLines.test(line);
}

export function isMatch({ faces, end }: Ticket): boolean {
  return !end && faces.filter(face => face !== null).length > 1;
}

export function ticketArt(face: Exclude<CardFace, 'gold'>, end: TicketEnd | undefined): string {
  if (!end) return faceArt(face, null);

  const lost = end === 'lose' || end === 'emoji';
  const wins = end === 'gold' || end === 'draw' || (face === 'cat') === lost;

  return faceArt(face, (face === 'cat') === wins ? 'nothing' : 'found');
}
