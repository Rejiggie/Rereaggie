import { Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from '@openng/optimus-ui/button';
import { DialogComponent } from 'rejiggie-client/dialog/dialog.cmp';
import { BarredDirective } from 'rejiggie-client/pointer-note/barred.dir';
import { PollFieldsComponent } from 'rejiggie-client/polls/poll-fields/poll-fields.cmp';
import { answersIn } from 'rejiggie-client/polls/poll.m';
import { AreaRequest, AreaToolService } from 'rejiggie-client/sorting/area-tool.svc';
import { ReaggieHubService } from '../../transport/transport-reaggie.svc';
import { PollZone, mostAnswers, pollAnswers, pollCommands, pollFits, zoneTint } from '../board-things.m';
import { injectHeard } from '../heard';
import { hostReasons } from '../host-tools/host-reasons';
import { reaggieRoom } from '../room-store';

@Component({
  selector: 'rereaggie-board-poll',
  templateUrl: './board-poll.cmp.html',
  imports: [BarredDirective, ButtonModule, DialogComponent, FormsModule, PollFieldsComponent],
})
export class BoardPollComponent {
  private readonly _areas = inject(AreaToolService);
  private readonly _desk = inject(ReaggieHubService);
  private readonly _store = inject(reaggieRoom);
  private readonly _isHeard = injectHeard();
  private _request?: AreaRequest;

  readonly visible = this._store.pollOpen;
  readonly question = signal('');
  readonly answers = signal('');
  readonly longestQuestion = 100;

  private readonly _answers = computed(() => answersIn(this.answers()));

  readonly lack = computed(() => {
    const answers = this._answers();

    if (!this.question().trim() || answers.length < 2 || answers.length > mostAnswers)
      return hostReasons.noPoll;

    return pollFits(this.question(), answers) ? '' : hostReasons.longPoll;
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => this.giveUp());

    effect(() => {
      if (this._store.poll().zones.length || !this._store.rights().has('Poll'))
        untracked(() => {
          this.visible.set(false);
          this.giveUp();
        });
    });
  }

  draw() {
    if (this.lack() || !this._isHeard()) return;

    this.visible.set(false);
    this.drawNext([]);
  }

  private drawNext(drawn: readonly PollZone[]) {
    const answers = pollAnswers(this._answers());
    const label = answers[drawn.length];

    this._store.pollDraft.set(label === undefined ? [] : drawn);

    if (label === undefined) return this.send(drawn);

    this._request = {
      hint: $localize`:@@jiggieHost.drawAnswer:Drag on the board to draw the area for "${label}:answer:" (${drawn.length + 1}:number: of ${answers.length}:count:).`,
      label,
      tint: zoneTint(drawn.length),
      taken: ({ x, y, w, h }) => {
        const from = this._desk.replica.toRoom(x, y);
        const to = this._desk.replica.toRoom(x + w, y + h);

        this.drawNext([
          ...drawn,
          {
            label,
            region: [
              [from.x, from.y],
              [to.x, to.y],
            ],
          },
        ]);
      },
      back: () => (drawn.length ? this.drawNext(drawn.slice(0, -1)) : this.visible.set(true)),
      canceled: () => this._store.pollDraft.set([]),
    };
    this._areas.startDrawing(this._request);
  }

  private send(drawn: readonly PollZone[]) {
    if (!this._isHeard()) {
      this.visible.set(true);

      return;
    }

    const regions = drawn.map(({ region }) => region);

    for (const line of pollCommands(this.question(), this._answers(), regions)) this._desk.say(line);

    this.question.set('');
    this.answers.set('');
  }

  private giveUp() {
    if (this._request && this._areas.request() === this._request) this._areas.cancel();
  }
}
