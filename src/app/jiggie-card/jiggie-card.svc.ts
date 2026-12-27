import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { whileSeen } from 'rejiggie-client/while-seen/while-seen';
import { reaggieCredentials } from '../credentials';
import { reaggieLive } from '../origin';
import { ReaggieBingoCard, ReaggieServerService } from '../server.svc';
import { CardLine, fullLines, keyOf, placeOf } from './card-lines.m';

const refreshMs = 60_000;
const dayMs = 86_400_000;

@Injectable({ providedIn: 'root' })
export class JiggieCardService {
  private readonly _server = inject(ReaggieServerService);
  private readonly _credentials = inject(reaggieCredentials);

  readonly asksItself = !inject(reaggieLive);

  readonly card = signal<ReaggieBingoCard | undefined>(undefined);
  readonly lines = computed(() => fullLines(this.card()?.grid ?? []).map(placeOf));

  /** A card given out without squares stays without them for good, so its code is never kept. */
  async show(code: string, keeps = false): Promise<ReaggieBingoCard> {
    const card = await firstValueFrom(this._server.bingoCard(code));

    if (card.grid.length) {
      if (keeps) this._credentials.bingoToken = card.token;
    } else if (this._credentials.bingoToken === card.token) this._credentials.bingoToken = '';

    if (!code) this._credentials.emptyCardAt = card.grid.length ? 0 : Date.now();

    this.card.set(card);

    return card;
  }

  /** Their server keeps every card it makes, so while it has no squares the page asks for one a day by itself. */
  restsEmpty(): boolean {
    const since = Date.now() - this._credentials.emptyCardAt;
    const rests = since >= 0 && since < dayMs;

    if (rests) this.card.set({ token: '', editable: false, grid: [] });

    return rests;
  }

  follow(): () => void {
    const ask = () => {
      const token = this.card()?.token;

      if (token) void this.show(token).catch(() => undefined);
    };

    return this.asksItself ? whileSeen(refreshMs, ask) : () => undefined;
  }

  news(): CardLine[] {
    const token = this.card()?.token;

    if (!token || token !== this._credentials.bingoToken) return [];

    const fresh = this._credentials.newLines(token, this.lines().map(keyOf));

    return this.lines().filter(line => fresh.includes(keyOf(line)));
  }
}
