import { Component, OnDestroy, computed, effect, inject, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { faTableCells } from '@fortawesome/free-solid-svg-icons';
import { ButtonModule } from '@openng/optimus-ui/button';
import { TileComponent } from 'rejiggie-client/layout/tile/tile.cmp';
import { TabletopService } from 'rejiggie-client/tabletop/tabletop.svc';
import { reaggieCredentials } from '../../credentials';
import { rereaggieHome, roomPath } from '../../home';
import { JiggieCardComponent } from '../../jiggie-card/jiggie-card.cmp';
import { JiggieCardService } from '../../jiggie-card/jiggie-card.svc';
import { namesOf } from '../../jiggie-card/line-names';
import { reaggieRoom } from '../room-store';

@Component({
  selector: 'rereaggie-jiggie-bingo-tile',
  templateUrl: './jiggie-bingo-tile.cmp.html',
  imports: [ButtonModule, JiggieCardComponent, RouterLink, TileComponent],
})
export class JiggieBingoTileComponent implements OnDestroy {
  private readonly _credentials = inject(reaggieCredentials);
  private readonly _store = inject(reaggieRoom);
  private readonly _room = inject(TabletopService).room;
  private readonly _bingo = inject(JiggieCardService);
  private readonly _unfollow = this._bingo.follow();

  readonly bingoPath = roomPath(inject(rereaggieHome), 'bingo');
  readonly icon = faTableCells;
  readonly card = this._bingo.card;
  readonly lines = this._bingo.lines;
  readonly mayAsk = computed(() => !this._bingo.asksItself && !!this._credentials.bingoToken);

  constructor() {
    effect(() => {
      const code = this._credentials.bingoToken;

      untracked(() => {
        if (code) {
          if (this._bingo.asksItself) this.ask();
        } else if (!this._bingo.restsEmpty() && this.card()?.grid.length) this._bingo.card.set(undefined);
      });
    });

    effect(() => {
      if (!this.lines().length || this._room.state() !== 'connected') return;

      untracked(() => {
        const news = this._bingo.news();

        if (news.length)
          this._store.remarks.next(
            $localize`:@@jiggieBingo.won:Bingo! Filled on your card: ${namesOf(news)}:lines:.`,
          );
      });
    });
  }

  ask() {
    void this._bingo.show(this._credentials.bingoToken).catch(() => undefined);
  }

  ngOnDestroy() {
    this._unfollow();
  }
}
