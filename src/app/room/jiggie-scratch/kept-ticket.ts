import { jsonOf } from 'rejiggie-client/stored/json.m';
import { Ticket, isUnfinished, readTicket } from './ticket.m';

const ticketKeyOf = (roomId: string) => `rejiggie-ticket:${roomId}`;

/** Their server takes every point of whoever asks for a new card while one with a cat is open. */
export function keepTicket(roomId: string, ticket: Ticket | undefined) {
  try {
    if (isUnfinished(ticket)) sessionStorage.setItem(ticketKeyOf(roomId), JSON.stringify(ticket));
    else sessionStorage.removeItem(ticketKeyOf(roomId));
  } catch {
    // The card then lasts as long as the page.
  }
}

export function keptTicket(roomId: string): Ticket | undefined {
  try {
    return readTicket(jsonOf(sessionStorage.getItem(ticketKeyOf(roomId))));
  } catch {
    return undefined;
  }
}
