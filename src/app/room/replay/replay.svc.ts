import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RoomHistory } from 'rejiggie-client/shapes/room.s';
import { ReaggieHubService } from '../../transport/transport-reaggie.svc';
import { reaggieAddress } from '../../origin';
import { ReaggieServerService } from '../../server.svc';
import { isSolo } from '../../solo/solo.m';
import { reaggieRoom } from '../room-store';
import { RoomPastService } from '../past.svc';
import { ReplayRecord, readReplay } from './replay-file.m';
import { groupsAt, historyOf, withBoards } from './replay-history.m';

@Injectable()
export class ReplayService {
  private readonly _server = inject(ReaggieServerService);
  private readonly _address = inject(reaggieAddress);
  private readonly _store = inject(reaggieRoom);
  private readonly _desk = inject(ReaggieHubService);

  private readonly _past = inject(RoomPastService);

  private _records: readonly ReplayRecord[] = [];

  constructor() {
    this._store.goBackAsked
      .pipe(takeUntilDestroyed())
      .subscribe(sequence =>
        this._past.bringBack(groupsAt(this._records, sequence, this._desk.replica.whole)),
      );
  }

  /** Of a new room the server has none yet. */
  private async file(): Promise<ArrayBuffer | undefined> {
    if (isSolo(this._desk.roomId)) return undefined;

    try {
      return await this._server.replay(this._desk.roomId);
    } catch (problem) {
      if (problem instanceof HttpErrorResponse && problem.status === 404) return undefined;

      throw problem;
    }
  }

  async read(): Promise<RoomHistory | undefined> {
    const file = await this.file();
    const startedAt = this._store.room()?.startTime ?? this._desk.serverNow();

    try {
      this._past.keep();
      this._records = withBoards(file && (await readReplay(file)), this._past.boards(), startedAt);

      return historyOf(
        this._records,
        startedAt,
        image => this._address.picture(image),
        this._desk.replica.whole,
      );
    } catch {
      throw new HttpErrorResponse({ status: 422 });
    }
  }
}
