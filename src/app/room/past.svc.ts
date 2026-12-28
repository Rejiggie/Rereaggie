import { Injectable, OnDestroy, effect, inject, signal, untracked } from '@angular/core';
import { PointerNotes } from 'rejiggie-client/pointer-note/pointer-note.svc';
import { TabletopService } from 'rejiggie-client/tabletop/tabletop.svc';
import { ReaggieHubService } from '../transport/transport-reaggie.svc';
import { PastBoard, encodeRevert, withMoment, withShownKept } from './past.m';
import { injectHeard } from './heard';
import { reaggieRoom } from './room-store';
import { ReaggieGroup } from '../transport/frames.s';

const keepEvery = 60_000;

@Injectable()
export class RoomPastService implements OnDestroy {
  private readonly _desk = inject(ReaggieHubService);
  private readonly _isHeard = injectHeard();
  private readonly _store = inject(reaggieRoom);
  private readonly _tabletop = inject(TabletopService);
  private readonly _notes = inject(PointerNotes);
  private readonly _timer = setInterval(() => this.keep(), keepEvery);

  readonly boards = signal<readonly PastBoard[]>([]);

  constructor() {
    effect(() => {
      if (this._tabletop.pieceCount() > 0 && this._store.rights().has('Rollback'))
        untracked(() => this.keep());
    });
  }

  bringBack(groups: readonly ReaggieGroup[]) {
    const { replica } = this._desk;
    const puzzles = replica.room?.sets ?? [];

    if (!puzzles.every((_, puzzle) => groups.some(({ set }) => set === puzzle))) {
      this._notes.warn($localize`:@@jiggiePast.puzzleAdded:A puzzle was added after this moment.`);

      return;
    }

    if (!this._isHeard()) return;

    this.keep();
    this._desk.send(encodeRevert(withShownKept(groups, replica), !!this._store.room()?.ext?.rotting));
  }

  keep() {
    const room = this._store.room();

    if (!room || !this._tabletop.pieceCount() || !this._store.rights().has('Rollback')) return;

    const groups = this._desk.replica.groups();

    if (groups.length)
      this.boards.update(past =>
        withMoment(past, {
          at: this._desk.serverNow(),
          message: encodeRevert(groups, !!room.ext?.rotting),
        }),
      );
  }

  ngOnDestroy() {
    clearInterval(this._timer);
  }
}
