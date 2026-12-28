import { computed, inject } from '@angular/core';
import type { OutsideTable } from 'rejiggie-client/table-resize/outside-table';
import { isSolo } from '../solo/solo.m';
import { leastBoard } from '../transport/edge.m';
import { ReaggieHubService } from '../transport/transport-reaggie.svc';
import { injectHeard } from './heard';
import { reaggieRoom } from './room-store';

export function injectTableSize(): OutsideTable {
  const store = inject(reaggieRoom);
  const desk = inject(ReaggieHubService);
  const isHeard = injectHeard();

  return {
    may: computed(() => store.rights().has('ResizeBoard') && !isSolo(store.roomId())),
    least: () => {
      const { replica } = desk;
      const { room } = replica;
      const { w, h } = room ? leastBoard(room, replica.groups()) : { w: 1, h: 1 };
      const [from, to] = [replica.toBoard(0, 0), replica.toBoard(w, h)];

      return { left: from.x, top: from.y, width: to.x - from.x, height: to.y - from.y };
    },
    save: ({ left, top, width, height }) => {
      const { board, room } = desk.replica;

      if (!room || !isHeard()) return;

      const edge = desk.replica.toRoom(
        ((left + width) * board.width) / 100,
        ((top + height) * board.height) / 100,
      );

      desk.say(`/grow ${Math.round(edge.x - room.boardWidth)} ${Math.round(edge.y - room.boardHeight)}`);
    },
  };
}
