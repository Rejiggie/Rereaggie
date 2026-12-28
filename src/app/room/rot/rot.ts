import { effect, inject } from '@angular/core';
import { TabletopService } from 'rejiggie-client/tabletop/tabletop.svc';
import { whileSeen } from 'rejiggie-client/while-seen/while-seen';
import { ReaggieHubService } from '../../transport/transport-reaggie.svc';
import { reaggieRoom } from '../room-store';
import { leftOfGroup, rots } from './rot.m';

const stepMs = 2000;

export function fadeRotting() {
  const { room } = inject(reaggieRoom);
  const tabletop = inject(TabletopService);
  const reaggie = inject(ReaggieHubService);

  effect(onCleanup => {
    const now = room();

    if (!rots(now)) return;

    const isSticky = !!now?.ext?.sticky;

    tabletop.fadeOf = ({ id }) => {
      const group = reaggie.replica.groupOf(id);

      return group ? leftOfGroup(group, isSticky, reaggie.serverNow()) : 1;
    };

    const endSteps = whileSeen(stepMs, () => tabletop.surface.invalidate());

    onCleanup(() => {
      endSteps();
      tabletop.fadeOf = undefined;
      tabletop.surface.invalidate();
    });
  });
}
