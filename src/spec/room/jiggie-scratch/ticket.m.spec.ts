import {
  Ticket,
  isMatch,
  isTicketGone,
  ticketAfter,
  ticketArt,
} from '../../../app/room/jiggie-scratch/ticket.m';

const told = (...messages: Record<string, unknown>[]) =>
  messages.reduce<Ticket | undefined>(ticketAfter, undefined);

const start = { type: 'scratch-card', status: 'start' };

describe('a scratch card of jiggie.fun', () => {
  it('starts covered, and each one with a number of its own', () => {
    expect(told(start)).toEqual({ number: 1, faces: Array(6).fill(null) });
    expect(told(start, start)?.number).toBe(2);
  });

  it('shows what the server says lies under a field', () => {
    const card = told(start, { choice: 4, val: 0 }, { choice: 1, val: 0 });

    expect(card?.faces).toEqual([null, 'jig', null, null, 'jig', null]);
    expect(isMatch(card as Ticket)).toBe(true);
    expect(card?.end).toBeUndefined();
  });

  it('ends as the server says', () => {
    const card = told(start, { choice: 0, val: 1 }, { choice: 5, val: 0, pts: 5, status: 'draw' });

    expect(card?.end).toBe('draw');
    expect(isMatch(card as Ticket)).toBe(false);
    expect(told(start, { choice: 2, val: 2, pts: 100, status: 'gold' })?.faces[2]).toBe('gold');
  });

  it('keeps what lies there when a field is told again without its number', () => {
    const card = told(start, { choice: 0, val: 1 });

    expect(ticketAfter(card, { val: 1 })).toEqual(card);
    expect(ticketAfter(undefined, { choice: 0, val: 1 })).toBeUndefined();
  });

  it('is gone when the server no longer has it', () => {
    expect(isTicketGone('No card to play')).toBe(true);
    expect(isTicketGone('What a loser... -10 pts.')).toBe(true);
    expect(isTicketGone('You need 5 pts to spawn a card.')).toBe(false);
  });

  it('cheers and mopes as on their page', () => {
    expect(ticketArt('jig', undefined)).toBe('jig-chan-still.png');
    expect([ticketArt('jig', 'win'), ticketArt('cat', 'win')]).toEqual([
      'jig-chan-win.gif',
      'emoji-lose.gif',
    ]);
    expect([ticketArt('jig', 'lose'), ticketArt('cat', 'emoji')]).toEqual([
      'jig-chan-lose.gif',
      'emoji-win.gif',
    ]);
    expect([ticketArt('jig', 'draw'), ticketArt('cat', 'draw')]).toEqual([
      'jig-chan-win.gif',
      'emoji-win.gif',
    ]);
  });
});
