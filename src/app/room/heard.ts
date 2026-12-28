import { inject } from '@angular/core';
import { TabletopService } from 'rejiggie-client/tabletop/tabletop.svc';
import { ReaggieHubService } from '../transport/transport-reaggie.svc';

/** Asked before something a player pressed is sent, which a lost line would drop. */
export function injectHeard(): () => boolean {
  const desk = inject(ReaggieHubService);
  const tabletop = inject(TabletopService);

  return () => {
    if (!desk.ready) tabletop.room.askedAway.set({ at: Date.now() });

    return desk.ready;
  };
}
