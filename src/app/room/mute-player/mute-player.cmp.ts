import { Component, computed, inject, signal } from '@angular/core';
import { ButtonModule } from '@openng/optimus-ui/button';
import { DialogComponent } from 'rejiggie-client/dialog/dialog.cmp';
import { MuteRange } from '../../accounts.m';
import { muteLabels } from '../../mute-labels';
import { ReaggieHubService } from '../../transport/transport-reaggie.svc';
import { injectHeard } from '../heard';
import { reaggieRoom } from '../room-store';

@Component({
  selector: 'rereaggie-mute-player',
  templateUrl: './mute-player.cmp.html',
  imports: [ButtonModule, DialogComponent],
})
export class MutePlayerComponent {
  private readonly _store = inject(reaggieRoom);
  private readonly _desk = inject(ReaggieHubService);
  private readonly _isHeard = injectHeard();

  readonly visible = signal(false);
  readonly ranges = ['exact', 'narrow', 'large', 'provider'] as const;
  readonly labels = muteLabels;
  readonly player = computed(() => this._store.users().find(({ id }) => id === this._store.muted()));
  readonly title = computed(() => {
    const name = this.player()?.name ?? '';

    return $localize`:@@jiggieMute.title:Mute ${name}:name:`;
  });

  open() {
    this.visible.set(true);
  }

  mute(range: MuteRange | 'provider') {
    const player = this.player();

    if (player && !this._isHeard()) return;
    if (player) this._desk.say(`/muteid ${player.id} ${range === 'provider' ? 'asn' : `ip ${range}`}`);

    this.visible.set(false);
  }
}
