import { DOCUMENT, Injectable, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { Subscription } from 'rxjs';
import { RoomChanges, RoomTotals } from 'rejiggie-client/shapes/room.s';
import { ReaggieRoomListing } from './room-listing';

const askAgainMs = 10_000;
const askAgainAtMostMs = 480_000;

/** Their server tells nothing by itself, so the list is asked for again while somebody looks at it. */
@Injectable()
export class ReaggieRoomLine {
  private readonly _document = inject(DOCUMENT);
  private readonly _listing = inject(ReaggieRoomListing);
  private readonly _route = inject(ActivatedRoute);

  readonly totals = signal<RoomTotals | undefined>(undefined);

  followRooms(includeNsfw: boolean, version: string, hear: (changes: RoomChanges) => void): () => void {
    let pause = askAgainMs;
    let askedAt = Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let asking: Subscription | undefined;

    const follow = () => {
      clearTimeout(timer);

      if (this._document.visibilityState === 'visible')
        timer = setTimeout(ask, Math.max(0, askedAt + pause - Date.now()));
    };
    const ask = () => {
      askedAt = Date.now();

      if (this._route.snapshot.fragment) return follow();

      asking?.unsubscribe();
      asking = this._listing.listed(includeNsfw).subscribe({
        next: rooms => {
          pause = askAgainMs;
          hear({ version, whole: true, totals: this._listing.totals(), rooms, gone: [] });
          follow();
        },
        error: () => {
          pause = Math.min(askAgainAtMostMs, pause * 2);
          follow();
        },
      });
    };

    this._document.addEventListener('visibilitychange', follow);
    follow();

    return () => {
      clearTimeout(timer);
      asking?.unsubscribe();
      this._document.removeEventListener('visibilitychange', follow);
    };
  }
}
