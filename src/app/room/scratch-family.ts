import { inject } from '@angular/core';
import { ScratchCardService } from 'rejiggie-client/scratch-card/scratch-card.svc';
import { MakeReaggieFamily } from '../transport/family.s';
import { isTicketGone, ticketAfter } from './jiggie-scratch/ticket.m';
import { reaggieRoom } from './room-store';
import { isOfServer } from './talk.m';

export const scratchFamily: MakeReaggieFamily = () => {
  const store = inject(reaggieRoom);
  const { open } = inject(ScratchCardService);

  return {
    texts: {
      'scratch-card': message => {
        store.keepTicket(ticketAfter(store.ticket(), message));

        if (message['status'] === 'start') open.set(true);
      },
      chat: message => {
        if (isOfServer(message) && isTicketGone(String(message['message']))) store.keepTicket(undefined);
      },
    },
  };
};
