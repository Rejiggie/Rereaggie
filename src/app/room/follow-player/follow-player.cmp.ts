import { Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { ButtonModule } from '@openng/optimus-ui/button';
import { DialogComponent } from 'rejiggie-client/dialog/dialog.cmp';
import { PointerNotes } from 'rejiggie-client/pointer-note/pointer-note.svc';
import { SwitchRowComponent } from 'rejiggie-client/switch-row/switch-row.cmp';
import { FollowEvent, eventsOf, followEvents, withEvent } from '../../accounts.m';
import { FollowService } from '../../follow/follow.svc';
import { theirFollowLabels } from '../../right-labels';
import { ReaggieHubService } from '../../transport/transport-reaggie.svc';
import { injectHeard } from '../heard';
import { reaggieRoom } from '../room-store';

@Component({
  selector: 'rereaggie-follow-player',
  templateUrl: './follow-player.cmp.html',
  imports: [ButtonModule, DialogComponent, SwitchRowComponent],
})
export class FollowPlayerComponent {
  private readonly _store = inject(reaggieRoom);
  private readonly _desk = inject(ReaggieHubService);
  private readonly _isHeard = injectHeard();
  private readonly _follow = inject(FollowService);
  private readonly _notes = inject(PointerNotes);
  private readonly _button = viewChild<ElementRef<HTMLElement>>('button');
  private readonly _bits = signal(0);

  readonly events = followEvents;
  readonly labels = theirFollowLabels;
  readonly visible = signal(false);
  readonly asking = signal(false);
  readonly chosen = computed(() => new Set(eventsOf(this._bits())));
  readonly player = computed(() => this._store.followable().find(({ id }) => id === this._store.followed()));
  readonly title = computed(() => {
    const name = this.player()?.name ?? '';

    return $localize`:@@jiggieFollow.title:Follow ${name}:name:`;
  });

  open() {
    this._bits.set(0);
    this.visible.set(true);
  }

  choose(event: FollowEvent, on: boolean) {
    this._bits.update(bits => withEvent(bits, event, on));
  }

  async ask() {
    const player = this.player();

    if (this.asking()) return;
    if (!player) return this.warn($localize`:@@jiggieFollow.gone:They have left the room.`);
    if (!this._bits()) return this.warn($localize`:@@jiggieFollow.chooseOne:Choose at least one.`);

    this.asking.set(true);

    try {
      const sub = await this._follow.subscribe();

      if (!sub)
        return this.warn($localize`:@@jiggieFollow.noWorker:Open jiggie.fun once in this browser first.`);

      if (!this._isHeard()) return;

      this._desk.send({ type: 'sub', sub });
      this._desk.say(`/requestfollowid ${player.id} ${this._bits()}`);
      this.visible.set(false);
    } catch {
      this.warn($localize`:@@jiggieFollow.notAllowed:Your browser doesn't allow notifications here.`);
    } finally {
      this.asking.set(false);
    }
  }

  private warn(text: string) {
    this._notes.warn(text, this._button()?.nativeElement);
  }
}
