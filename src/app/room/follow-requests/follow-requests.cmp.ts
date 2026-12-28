import { Component, computed, inject } from '@angular/core';
import { ButtonModule } from '@openng/optimus-ui/button';
import { ReaggieHubService } from '../../transport/transport-reaggie.svc';
import { eventsOf } from '../../accounts.m';
import { followLabels } from '../../right-labels';
import { injectHeard } from '../heard';
import { reaggieRoom } from '../room-store';

@Component({
  selector: 'rereaggie-follow-requests',
  templateUrl: './follow-requests.cmp.html',
  imports: [ButtonModule],
})
export class FollowRequestsComponent {
  private readonly _store = inject(reaggieRoom);
  private readonly _desk = inject(ReaggieHubService);
  private readonly _isHeard = injectHeard();

  readonly request = computed(() => {
    const request = this._store.followRequests().at(0);

    return (
      request && {
        id: request.id,
        name: this._store.users().find(({ id }) => id === request.from)?.name ?? '',
        events: eventsOf(request.events).map(event => followLabels[event]),
      }
    );
  });

  answer(id: string, accepted: boolean) {
    if (accepted && !this._isHeard()) return;
    if (accepted) this._desk.say(`/acceptfollowrequest ${id}`);

    this._store.followRequests.update(asked => asked.filter(request => request.id !== id));
  }
}
