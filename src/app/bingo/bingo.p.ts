import { Component, OnDestroy, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { FaIconLibrary, FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { faDice, faTrophy } from '@fortawesome/free-solid-svg-icons';
import { ButtonModule } from '@openng/optimus-ui/button';
import { InputTextModule } from '@openng/optimus-ui/inputtext';
import { SelectModule } from '@openng/optimus-ui/select';
import { firstValueFrom } from 'rxjs';
import { PictureFieldComponent } from 'rejiggie-client/account/picture-field/picture-field.cmp';
import { PageHeaderComponent } from 'rejiggie-client/page-header/page-header.cmp';
import { FooterComponent } from 'rejiggie-client/pages/lobby/footer/footer.cmp';
import { PointerNoteDirective } from 'rejiggie-client/pointer-note/pointer-note.dir';
import { reaggieCredentials } from '../credentials';
import { JiggieCardComponent } from '../jiggie-card/jiggie-card.cmp';
import { JiggieCardService } from '../jiggie-card/jiggie-card.svc';
import { namesOf } from '../jiggie-card/line-names';
import { ReaggieBingoCard, ReaggieCondition, ReaggieReward, ReaggieServerService } from '../server.svc';

const rewardSizes: Record<ReaggieReward, { width: number; height: number }> = {
  icon: { width: 256, height: 256 },
  banner: { width: 490, height: 144 },
};

const failed = () => $localize`:@@jiggieBingo.refused:That didn't work.`;

@Component({
  templateUrl: './bingo.p.html',
  imports: [
    ButtonModule,
    FontAwesomeModule,
    FormsModule,
    InputTextModule,
    JiggieCardComponent,
    PictureFieldComponent,
    PointerNoteDirective,
    SelectModule,
    FooterComponent,
    PageHeaderComponent,
  ],
})
export class BingoPage implements OnDestroy {
  private readonly _server = inject(ReaggieServerService);
  private readonly _credentials = inject(reaggieCredentials);

  private readonly _bingo = inject(JiggieCardService);
  private readonly _route = inject(ActivatedRoute);
  private readonly _router = inject(Router);
  private readonly _unfollow = this._bingo.follow();

  readonly namesOf = namesOf;
  readonly sizes = rewardSizes;
  readonly card = this._bingo.card;
  readonly lines = this._bingo.lines;
  readonly code = signal(this._credentials.bingoToken);
  readonly notice = signal('');
  readonly busy = signal(false);

  readonly draft = signal<ReaggieBingoCard['grid'] | undefined>(undefined);
  readonly chosen = signal(0);

  readonly isEmpty = computed(() => this.card()?.grid.length === 0);

  readonly grid = computed(() => this.draft() ?? this.card()?.grid ?? []);

  readonly choices = computed(() => {
    const draft = this.draft() ?? [];
    const others = new Set(draft.filter((_, at) => at !== this.chosen()).map(({ id }) => id));

    return this._conditions().filter(({ id }) => !others.has(id));
  });

  private readonly _conditions = signal<readonly ReaggieCondition[]>([]);

  constructor() {
    inject(FaIconLibrary).addIcons(faDice, faTrophy);

    this._route.queryParamMap
      .pipe(takeUntilDestroyed())
      .subscribe(asked => this.open(asked.get('token')?.trim()));

    if (!this.busy() && (this.code() || !this._bingo.restsEmpty())) void this.load();
  }

  ngOnDestroy() {
    this._unfollow();
  }

  load(keep = true) {
    return this.attempt(async () => {
      const asked = this.code();
      const isTyped = !!asked.trim() && asked.trim() !== this._credentials.bingoToken;
      const card = await this._bingo.show(asked.trim(), keep);

      if (this.code() === asked) this.code.set(card.grid.length || isTyped ? card.token : '');

      this._bingo.news();
      this.draft.set(undefined);
    });
  }

  edit() {
    return this.attempt(async () => {
      this._conditions.set(await firstValueFrom(this._server.bingoConditions()));
      this.chosen.set(0);
      this.draft.set([...(this.card()?.grid ?? [])]);
    });
  }

  put(id: string) {
    const condition = this._conditions().find(each => each.id === id);

    if (!condition) return;

    this.draft.update(draft =>
      draft?.map((square, at) =>
        at === this.chosen() ? { id, condition: condition.desc, checked: false } : square,
      ),
    );
  }

  save() {
    const card = this.card();
    const draft = this.draft();

    if (!card || !draft) return undefined;

    return this.attempt(async () => {
      const squares = draft.map(({ id }) => id);

      await firstValueFrom(this._server.saveBingoCard(card.token, squares));
      this.card.set({ ...card, editable: false, grid: draft });
      this.draft.set(undefined);
      this.notice.set($localize`:@@jiggieBingo.saved:Your card is saved.`);
    });
  }

  async reward(kind: ReaggieReward, picture: Blob): Promise<string> {
    const card = this.card();

    if (!card) return '';

    try {
      await firstValueFrom(this._server.rewardBingo(kind, card.token, picture));

      return '';
    } catch {
      return failed();
    }
  }

  readonly keepIcon = (picture: Blob) => this.reward('icon', picture);
  readonly keepBanner = (picture: Blob) => this.reward('banner', picture);

  private open(linked?: string) {
    if (!linked) return;

    this.code.set(linked);
    void this.load(!this._credentials.bingoToken);
    void this._router.navigate([], {
      relativeTo: this._route,
      queryParams: { token: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  private async attempt(work: () => Promise<void>) {
    if (this.busy()) return;

    this.busy.set(true);
    this.notice.set('');

    try {
      await work();
    } catch {
      this.notice.set(failed());
    } finally {
      this.busy.set(false);
    }
  }
}
