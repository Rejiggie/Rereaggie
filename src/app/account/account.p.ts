import { Component, LOCALE_ID, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { FaIconLibrary, FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import {
  faBell,
  faCheck,
  faCube,
  faKey,
  faUser,
  faUserShield,
  faVolumeXmark,
} from '@fortawesome/free-solid-svg-icons';
import { ButtonModule } from '@openng/optimus-ui/button';
import { InputTextModule } from '@openng/optimus-ui/inputtext';
import { TimeoutError, firstValueFrom } from 'rxjs';
import { ColorPickerComponent } from 'rejiggie-client/color-picker/color-picker.cmp';
import { PanelTitleComponent } from 'rejiggie-client/panel-title/panel-title.cmp';
import { NameFieldComponent } from 'rejiggie-client/player/name-field/name-field.cmp';
import { normalizeColor, normalizeName } from 'rejiggie-client/player/profile.m';
import { ProfileService } from 'rejiggie-client/player/profile.svc';
import { PageHeaderComponent } from 'rejiggie-client/page-header/page-header.cmp';
import { FooterComponent } from 'rejiggie-client/pages/lobby/footer/footer.cmp';
import { PointerNoteDirective } from 'rejiggie-client/pointer-note/pointer-note.dir';
import { QuestionComponent } from 'rejiggie-client/question/question.cmp';
import { SwitchRowComponent } from 'rejiggie-client/switch-row/switch-row.cmp';
import {
  FollowEvent,
  ReaggieAccount,
  ReaggieRecord,
  RecordList,
  eventsOf,
  exportOf,
  exportedAccounts,
  followEvents,
  newCodeOf,
  newcomer,
  withEvent,
} from '../accounts.m';
import { reaggieCredentials } from '../credentials';
import { FollowService } from '../follow/follow.svc';
import { reaggieGate } from '../gate';
import { rereaggieHome, roomPath } from '../home';
import { muteLabels } from '../mute-labels';
import { followLabels, rightLabels, theirFollowLabels } from '../right-labels';
import { FollowedPlayer, ReaggieServerService } from '../server.svc';

const codeLength = 24;

interface ShownList {
  list: RecordList;
  icon: string;
  title: string;
  none: string;
  remove: string;
  entries: { id: string; name: string; detail: string }[];
}

@Component({
  templateUrl: './account.p.html',
  imports: [
    ButtonModule,
    ColorPickerComponent,
    FontAwesomeModule,
    FormsModule,
    PointerNoteDirective,
    RouterLink,
    SwitchRowComponent,
    NameFieldComponent,
    InputTextModule,
    PanelTitleComponent,
    QuestionComponent,
    FooterComponent,
    PageHeaderComponent,
  ],
})
export class AccountPage {
  private readonly _credentials = inject(reaggieCredentials);
  private readonly _server = inject(ReaggieServerService);
  private readonly _gate = inject(reaggieGate);
  private readonly _follow = inject(FollowService);
  private readonly _question = viewChild.required(QuestionComponent);

  readonly dropText = $localize`:@@jiggieAccount.drop:Take off this browser`;
  private readonly _rejiggie = inject(ProfileService).kept();
  private readonly _day = new Intl.DateTimeFormat(inject(LOCALE_ID), { dateStyle: 'medium' });

  readonly home = inject(rereaggieHome);
  readonly bingoPath = roomPath(this.home, 'bingo');
  readonly accounts = this._credentials.accounts;
  readonly account = this._credentials.account;
  readonly record = signal<ReaggieRecord | undefined>(undefined);
  readonly rooms = signal(this._credentials.roomsNewestFirst());
  readonly typed = signal('');
  readonly notice = signal('');
  readonly busy = signal(false);

  readonly nameWithout = this._rejiggie.name || $localize`:@@jiggieAccount.anonymous:Anonymous`;
  readonly shownColor = computed(() => this.account()?.color || this._rejiggie.color || newcomer.color);

  readonly followEvents = followEvents;
  readonly followLabels = followLabels;
  private readonly _freelyFollowed = signal(this._credentials.freelyFollowed);
  readonly unasked = computed(() => new Set(eventsOf(this._freelyFollowed())));

  readonly lists = computed<ShownList[]>(() => {
    const { mutelist, trustees, followers } = this.record() ?? {
      mutelist: [],
      trustees: [],
      followers: [],
    };

    return [
      {
        list: 'mutelist',
        icon: 'volume-xmark',
        title: $localize`:@@jiggieCode.muted:Muted players`,
        none: $localize`:@@jiggieAccount.noMuted:Nobody.`,
        remove: $localize`:@@jiggieCode.unmuteOne:Unmute`,
        entries: mutelist.map(one => this.entry(one, [muteLabels[one.spec ?? 'provider']])),
      },
      {
        list: 'trustees',
        icon: 'user-shield',
        title: $localize`:@@jiggieAccount.trusted:Players with rights in your rooms`,
        none: $localize`:@@jiggieAccount.noTrusted:Nobody.`,
        remove: $localize`:@@jiggieAccount.remove:Remove`,
        entries: trustees.map(one =>
          this.entry(
            one,
            one.perms.map(right => rightLabels[right] ?? right),
          ),
        ),
      },
      {
        list: 'followers',
        icon: 'bell',
        title: $localize`:@@jiggieAccount.followers:Players who follow you`,
        none: $localize`:@@jiggieAccount.noFollowers:Nobody yet.`,
        remove: $localize`:@@jiggieAccount.remove:Remove`,
        entries: followers.map(one =>
          this.entry(
            one,
            eventsOf(one.permissions).map(event => followLabels[event]),
          ),
        ),
      },
    ];
  });

  readonly followed = signal<FollowedPlayer[]>([]);
  readonly followedLines = computed(() =>
    this.followed().map(({ name, date, perms }) => ({
      name,
      detail: [this._day.format(date), ...eventsOf(perms).map(event => theirFollowLabels[event])].join(' · '),
    })),
  );

  private readonly _token = computed(() => this.account()?.token ?? '');

  private readonly _made = new Set<string>();

  constructor() {
    inject(FaIconLibrary).addIcons(faBell, faCheck, faCube, faKey, faUser, faUserShield, faVolumeXmark);

    if (this._follow.isPossible)
      void this._follow.followed().then(
        followed => this.followed.set(followed),
        () => undefined,
      );

    effect(() => {
      const token = this._token();

      this.record.set(undefined);

      if (token && !this._made.has(token)) untracked(() => void this.attempt(() => this.read(token)));
    });
  }

  labelOf(name: string, place: number): string {
    return name || $localize`:@@jiggieAccount.nth:Account ${place + 1}:number:`;
  }

  use(token: string) {
    this.notice.set('');
    this._credentials.token = token;
  }

  make() {
    const token = newCodeOf(crypto.getRandomValues(new Uint8Array(codeLength)));

    this._made.add(token);
    this._credentials.keepAccount({ token, name: '', color: '' });
    this.use(token);
  }

  add() {
    const token = this.typed().trim();

    if (!token) return undefined;

    const exported = exportedAccounts(token);

    if (exported.length) {
      this.keep(exported);
      this.typed.set('');
      return undefined;
    }

    return this.attempt(async () => {
      const { name } = await firstValueFrom(this._server.account(token));

      if (!this.accounts().some(account => account.token === token))
        this._credentials.keepAccount({
          token,
          name: name === this._rejiggie.name ? '' : normalizeName(name),
          color: '',
        });

      this.typed.set('');
      this.use(token);
    });
  }

  save() {
    const url = URL.createObjectURL(new Blob([exportOf(this.accounts())], { type: 'application/json' }));
    const link = document.createElement('a');

    link.href = url;
    link.download = 'jiggie-accounts.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }

  async readFile(input: HTMLInputElement) {
    const accounts = exportedAccounts((await input.files?.[0]?.text()) ?? '');

    input.value = '';

    if (accounts.length) this.keep(accounts);
    else this.notice.set($localize`:@@jiggieAccount.noneInFile:There are no accounts in that file.`);
  }

  private keep(accounts: readonly ReaggieAccount[]) {
    const known = new Set(this.accounts().map(({ token }) => token));

    for (const { token, name, color } of accounts)
      if (!known.has(token))
        this._credentials.keepAccount({ token, name: normalizeName(name), color: normalizeColor(color) });

    this.use(accounts[0].token);
  }

  confirmDrop(token: string) {
    this._question().ask({
      header: this.dropText,
      message: $localize`:@@jiggieAccount.dropSure:Take this account off this browser? You can only get it back with its key.`,
      yes: $localize`:@@jiggieAccount.dropYes:Take it off`,
      act: () => this._credentials.dropAccount(token),
    });
  }

  async copy(token: string) {
    try {
      await navigator.clipboard.writeText(token);
      this.notice.set($localize`:@@jiggieAccount.copied:Key copied.`);
    } catch {
      this.notice.set($localize`:@@jiggieAccount.notCopied:Your browser didn't allow copying.`);
    }
  }

  rename(name: string) {
    const account = this.account();

    if (account) this._credentials.keepAccount({ ...account, name });
  }

  recolor(color: string) {
    const account = this.account();

    if (account) this._credentials.keepAccount({ ...account, color });
  }

  remove(list: RecordList, id: string) {
    const token = this._token();

    return this.attempt(async () => {
      await firstValueFrom(this._server.forgetEntry(token, list, id));
      this.record.update(
        record => record && { ...record, [list]: record[list].filter(entry => entry.id !== id) },
      );
      this._credentials.tellOtherTabsRecordChanged();
    });
  }

  unfollow(place: number) {
    return this.attempt(async () => {
      await this._follow.stop(place);
      this.followed.set(await this._follow.followed());
    });
  }

  allow(event: FollowEvent, on: boolean) {
    this._freelyFollowed.update(events => withEvent(events, event, on));
    this._credentials.freelyFollowed = this._freelyFollowed();
  }

  forgetRoom(room: string) {
    this._credentials.forgetRoom(room);
    this.rooms.set(this._credentials.roomsNewestFirst());
  }

  private async read(token: string) {
    const record = await firstValueFrom(this._server.account(token));

    if (token === this._token()) this.record.set(record);
  }

  private entry({ id, name, date }: { id: string; name: string; date: number }, details: string[]) {
    return { id, name, detail: [this._day.format(date), ...details].join(' · ') };
  }

  private async attempt(act: () => Promise<void>) {
    this.busy.set(true);
    this.notice.set('');

    try {
      await act();
    } catch (error) {
      this.notice.set(
        this._gate.refused() ||
          (error instanceof TimeoutError
            ? $localize`:@@jiggieLive.unknownCode:No answer for this key. A new key works after you've entered a room with it.`
            : $localize`:@@newRoom.noAnswer:The server didn't answer.`),
      );
    } finally {
      this.busy.set(false);
    }
  }
}
