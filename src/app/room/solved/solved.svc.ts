import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { EndSource } from 'rejiggie-client/end-card/end-source';
import { TabletopService } from 'rejiggie-client/tabletop/tabletop.svc';
import { whileSeen } from 'rejiggie-client/while-seen/while-seen';
import { rereaggieHome, roomPath } from '../../home';
import { ListedReaggieRoom } from '../../listing.m';
import { ReaggieServerService } from '../../server.svc';
import { ReaggieHubService } from '../../transport/transport-reaggie.svc';
import { reaggieRoom } from '../room-store';
import { roomOfHost } from './solved.m';

const lookEvery = 10_000;
const looks = 12;

@Injectable()
export class SolvedService implements EndSource {
  private readonly _store = inject(reaggieRoom);
  private readonly _server = inject(ReaggieServerService);
  private readonly _desk = inject(ReaggieHubService);
  private readonly _transport = inject(TabletopService).room.transport;
  private readonly _home = inject(rereaggieHome);
  private readonly _found = signal<ListedReaggieRoom | undefined>(undefined);

  private readonly _host = computed(
    () =>
      this._store.users().find(({ isHost }) => Array.isArray(isHost) && isHost.includes('RoomCreator'))
        ?.name ?? '',
  );

  readonly solved = computed(
    () => !!this._store.room()?.endTime && !this._desk.problem() && this._transport() !== 'local',
  );

  readonly favorite = computed(() => this._store.awards().favorite ?? '');
  readonly deadweight = computed(() => this._store.awards().deadweight ?? '');

  readonly next = computed(() => {
    const room = this._found();

    return room && { name: room.name || room.id, path: roomPath(this._home, room.id) };
  });

  constructor() {
    effect(onCleanup => {
      const host = this._host();

      if (!this.solved() || !host || this._found()) return;

      let left = looks;
      const look = () => {
        if (!left--) return stop();

        this._server.rooms().subscribe({
          next: rooms => this._found.set(roomOfHost(rooms, host, this._desk.roomId)),
          error: () => undefined,
        });
      };
      const stop = whileSeen(lookEvery, look);

      untracked(look);
      onCleanup(stop);
    });
  }
}
