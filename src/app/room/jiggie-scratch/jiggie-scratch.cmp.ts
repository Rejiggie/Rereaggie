import { Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { ButtonModule } from '@openng/optimus-ui/button';
import { ArtService } from 'rejiggie-client/art/art.svc';
import { DialogComponent } from 'rejiggie-client/dialog/dialog.cmp';
import { BarredDirective } from 'rejiggie-client/pointer-note/barred.dir';
import { PriceComponent } from 'rejiggie-client/points/price/price.cmp';
import { CardFieldComponent } from 'rejiggie-client/scratch-card/card-field/card-field.cmp';
import {
  cardText,
  faceName,
  fieldLabel,
  refusalText,
  stepText,
} from 'rejiggie-client/scratch-card/card-texts';
import { CardFace } from 'rejiggie-client/scratch-card/card.s';
import { GoldPieceComponent } from 'rejiggie-client/scratch-card/gold-piece/gold-piece.cmp';
import { ScratchCardService } from 'rejiggie-client/scratch-card/scratch-card.svc';
import { SoundService } from 'rejiggie-client/sound/sound.svc';
import { ConnectionService } from 'rejiggie-client/tabletop/transport/connection.svc';
import { reaggieRoom } from '../room-store';
import { TicketEnd, isMatch, isUnfinished, prizes, ticketArt, ticketFields, ticketPrice } from './ticket.m';

const answerPatience = 5000;
const raspEvery = 80;

@Component({
  selector: 'rereaggie-jiggie-scratch',
  templateUrl: './jiggie-scratch.cmp.html',
  imports: [
    BarredDirective,
    ButtonModule,
    CardFieldComponent,
    DialogComponent,
    GoldPieceComponent,
    PriceComponent,
  ],
})
export class JiggieScratchComponent {
  private readonly _room = inject(ConnectionService);
  private readonly _art = inject(ArtService);
  private readonly _sound = inject(SoundService);
  private readonly _loaded = signal(false);
  private _patience?: ReturnType<typeof setTimeout>;
  private _raspedAt = 0;

  readonly open = inject(ScratchCardService).open;
  readonly ticket = inject(reaggieRoom).ticket;
  readonly price = ticketPrice;
  readonly waiting = signal(false);
  readonly balance = computed(() => this._room.balance() ?? 0);
  readonly playing = computed(() => isUnfinished(this.ticket()));

  readonly closed = computed(() => (this.balance() < ticketPrice ? refusalText('points') : ''));

  readonly fields = computed(() => {
    const ticket = this.ticket();

    return Array.from({ length: ticketFields }, (_, at) => {
      const face = ticket?.faces[at] ?? null;

      return {
        key: `${ticket?.number ?? 0}-${at}`,
        at,
        gold: face === 'gold',
        picture: face ? this.picture(face, ticket?.end) : '',
        label: fieldLabel(at, face && { face, points: 0 }),
        waits: !!ticket && isMatch(ticket) && !face,
        idle: !!ticket?.end && !face,
      };
    });
  });

  readonly prizes = computed(() =>
    prizes.map(({ end, faces, points }) => ({
      end,
      won: this.ticket()?.end === end,
      pays: points === 'all' ? $localize`:@@jiggieScratch.all:All your points` : `${points}`,
      pictures: faces.map(face => ({ face, name: faceName(face), url: this.picture(face, undefined) })),
    })),
  );

  readonly status = computed(() => {
    const ticket = this.ticket();

    if (!ticket) return '';

    return ticket.end ? endText(ticket.end) : stepText(isMatch(ticket) ? 'third' : 'two');
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      clearTimeout(this._patience);
      this.open.set(false);
    });

    void this._art.load('scratch-card').then(() => this._loaded.set(true));

    effect(() => {
      const end = this.ticket()?.end;

      untracked(() => {
        this.answered();

        if (this.open() && (end === 'gold' || end === 'jackpot' || end === 'win')) this._sound.prize();
      });
    });
  }

  buy() {
    if (!this.waiting() && !this.closed()) this.ask('/card');
  }

  scratch(field: number) {
    this.ask(`/card ${field}`);
  }

  rasp() {
    const now = performance.now();

    if (now - this._raspedAt < raspEvery) return;

    this._raspedAt = now;
    this._sound.scratch();
  }

  private ask(command: string) {
    this.waiting.set(true);
    clearTimeout(this._patience);
    this._patience = setTimeout(() => this.answered(), answerPatience);
    this._room.say(command);
  }

  private answered() {
    clearTimeout(this._patience);
    this.waiting.set(false);
  }

  private picture(face: CardFace, end: TicketEnd | undefined): string {
    if (face === 'gold') return face;

    return this._loaded() ? this._art.url('scratch-card', ticketArt(face, end)) : '';
  }
}

function endText(end: TicketEnd): string {
  switch (end) {
    case 'gold':
      return cardText('gold', 100);
    case 'jackpot':
      return cardText('jackpot', 100);
    case 'win':
      return $localize`:@@jiggieScratch.win:Two of me: 10 points for you!`;
    case 'draw':
      return $localize`:@@jiggieScratch.draw:One of each: you get your 5 points back.`;
    case 'lose':
      return $localize`:@@jiggieScratch.lose:Two cats: they take 10 of your points.`;
    case 'emoji':
      return $localize`:@@jiggieScratch.emoji:Three cats: they take all your points.`;
  }
}
