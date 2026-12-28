import { Injectable, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { Observable, finalize, map } from 'rxjs';
import { RoomListing, RoomSummary, RoomTotals } from 'rejiggie-client/shapes/room.s';
import { servePictureFrom } from 'rejiggie-client/tabletop/surface/picture-store';
import { rereaggieHome, roomPath } from '../home';
import { busiestFirst, summaryOf } from '../listing.m';
import { reaggieAddress } from '../origin';
import { ReaggieServerService } from '../server.svc';

@Injectable()
export class ReaggieRoomListing {
  private readonly _server = inject(ReaggieServerService);
  private readonly _address = inject(reaggieAddress);
  private readonly _route = inject(ActivatedRoute);
  private readonly _home = inject(rereaggieHome);

  readonly isAnswered = signal(false);

  readonly totals = signal<RoomTotals>({ active: 0, players: 0 });

  list(includeNsfw: boolean): Observable<RoomListing> {
    return this.listed(includeNsfw).pipe(
      map(result => ({ result, version: 'asked', totals: this.totals() }) as RoomListing),
    );
  }

  listed(includeNsfw: boolean): Observable<RoomSummary[]> {
    return this._server.rooms(this._route.snapshot.queryParamMap.get('key') ?? '').pipe(
      map(rooms => {
        const all = busiestFirst(rooms).map(room => summaryOf(room, roomPath(this._home, room.id).slice(1)));
        const listed = all.filter(room => includeNsfw || !room.isMarkedAsNsfw);

        this.totals.set({ active: 0, players: 0, hiddenNsfw: all.length - listed.length });

        for (const { thumbnail } of listed)
          if (thumbnail) servePictureFrom(thumbnail, this._address.picture(thumbnail));

        return listed;
      }),
      finalize(() => this.isAnswered.set(true)),
    );
  }
}
