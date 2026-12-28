import {
  AfterViewInit,
  Component,
  OnDestroy,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { FaIconLibrary, FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { faPuzzlePiece } from '@fortawesome/free-solid-svg-icons';
import { BoardFunComponent } from 'rejiggie-client/board-fun/board-fun.cmp';
import { LateDialog } from 'rejiggie-client/late-dialog/late-dialog';
import { LayoutService } from 'rejiggie-client/layout/layout.svc';
import { LoadingScreenComponent } from 'rejiggie-client/loading-screen/loading-screen.cmp';
import { ProfileService } from 'rejiggie-client/player/profile.svc';
import { ReportRoomComponent } from 'rejiggie-client/report-room/report-room.cmp';
import { RoomDoorComponent } from 'rejiggie-client/room-door/room-door.cmp';
import { RoomPanelsComponent } from 'rejiggie-client/room-panels/room-panels.cmp';
import { ScratchCardService } from 'rejiggie-client/scratch-card/scratch-card.svc';
import { awayTooLongText } from 'rejiggie-client/tabletop/away-text';
import { followRules } from 'rejiggie-client/tabletop/follow-rules';
import { TabletopComponent } from 'rejiggie-client/tabletop/tabletop.cmp';
import { TabletopService } from 'rejiggie-client/tabletop/tabletop.svc';
import { offerPlayingTour } from 'rejiggie-client/tour/playing';
import { BoardEffectsComponent } from './board-effects/board-effects.cmp';
import { unitOf } from './board-fun/fun.m';
import { BoardThingsComponent } from './board-things/board-things.cmp';
import { reaggieCredentials } from '../credentials';
import { holdCameraKeys } from './camera/camera-keys';
import { enterRoom } from './enter-room';
import { reaggieGate } from '../gate';
import { rereaggieHome, roomPath } from '../home';
import { reaggieAddress, reaggieLive } from '../origin';
import { WarnedComponent } from '../warned/warned.cmp';
import { pendingClose } from '../warned/warned.m';
import { FollowPlayerComponent } from './follow-player/follow-player.cmp';
import { MutePlayerComponent } from './mute-player/mute-player.cmp';
import { FollowRequestsComponent } from './follow-requests/follow-requests.cmp';
import { BoardPollComponent } from './board-poll/board-poll.cmp';
import { HostToolsComponent } from './host-tools/host-tools.cmp';
import { JiggieScratchComponent } from './jiggie-scratch/jiggie-scratch.cmp';
import { reaggiePageServices } from './page-services';
import { reaggieRoom } from './room-store';
import { fadeRotting } from './rot/rot';
import { showTabTitle } from '../tab-title';
import { soloElsewhere, soloUnread } from '../solo/solo.m';
import { ReaggieHubService } from '../transport/transport-reaggie.svc';
import { WelcomeService } from '../welcome/welcome.svc';

@Component({
  templateUrl: './jiggie.p.html',
  providers: [TabletopService, reaggiePageServices],
  imports: [
    LoadingScreenComponent,
    BoardEffectsComponent,
    BoardFunComponent,
    BoardThingsComponent,
    FollowPlayerComponent,
    FollowRequestsComponent,
    FontAwesomeModule,
    BoardPollComponent,
    HostToolsComponent,
    JiggieScratchComponent,
    ReportRoomComponent,
    RoomDoorComponent,
    RoomPanelsComponent,
    RouterLink,
    TabletopComponent,
    WarnedComponent,
    MutePlayerComponent,
  ],
})
export class JiggiePage implements AfterViewInit, OnDestroy {
  readonly tabletop = inject(TabletopService);
  readonly room = this.tabletop.room;
  readonly reaggie = inject(ReaggieHubService);
  readonly layout = inject(LayoutService);
  readonly refused = inject(reaggieGate).refused;
  readonly isLive = inject(reaggieLive);
  readonly home = inject(rereaggieHome);
  readonly rules = roomPath(this.home, 'rules');
  readonly scratchCard = inject(ScratchCardService);

  private readonly _store = inject(reaggieRoom);

  readonly unit = computed(() => {
    this._store.room();

    return unitOf(this.reaggie.replica);
  });

  readonly roomId = inject(ActivatedRoute).snapshot.paramMap.get('room') ?? '';

  readonly lost = computed(() => this.room.transport() === 'local');
  readonly awayTooLong = awayTooLongText();

  readonly notSignedIn = 'not authenticated';
  readonly soloElsewhere = soloElsewhere;
  readonly soloUnread = soloUnread;
  readonly signIn = inject(reaggieAddress).isTheirSite
    ? `/login?room=${encodeURIComponent(this.roomId)}`
    : '';

  readonly warned = computed(() => this.reaggie.said() === pendingClose);

  private readonly _reportDialog = viewChild<ReportRoomComponent>('reportDialog');
  readonly report = new LateDialog(this._reportDialog);

  private readonly _followDialog = viewChild<FollowPlayerComponent>('followDialog');
  readonly follow = new LateDialog(this._followDialog);

  private readonly _muteDialog = viewChild<MutePlayerComponent>('muteDialog');
  readonly mute = new LateDialog(this._muteDialog);

  private readonly _asked = signal(false);
  private readonly _welcome = inject(WelcomeService);
  private readonly _profile = inject(ProfileService);
  private readonly _unanswered = signal(0);
  private readonly _left = new AbortController();

  readonly retrying = computed(() => !this._asked() && this._unanswered() > 1);

  readonly screened = computed(
    () => this.retrying() || (this.lost() && (!this._asked() || !!this.refused() || !!this.reaggie.said())),
  );

  readonly shut = computed(() => this.room.banned() || this.room.deleted());

  readonly failed = computed(() => this._asked() && this.room.state() === 'idle' && !this.shut());

  constructor() {
    this.layout.areaInRow.set(false);
    this.layout.gamesInRow.set(false);
    this.layout.labels.bingo = $localize`:@@bingo.title:Bingo`;
    const { account, changedElsewhere } = inject(reaggieCredentials);
    const store = this._store;

    showTabTitle(() => store.titleOf(this.roomId));

    effect(() => {
      account();

      if (untracked(this._asked)) untracked(() => this._profile.load(true));
    });

    effect(() => {
      if (changedElsewhere() && untracked(this._asked)) untracked(() => this.reaggie.useAccount());
    });

    store.reportAsked.pipe(takeUntilDestroyed()).subscribe(() => this.report.open());
    store.muteAsked.pipe(takeUntilDestroyed()).subscribe(() => this.mute.open());
    store.followAsked.pipe(takeUntilDestroyed()).subscribe(() => this.follow.open());
    this.room.take(this.reaggie);
    inject(FaIconLibrary).addIcons(faPuzzlePiece);

    effect(() => {
      const { name, color } = this._profile.shown();

      if (this._asked()) untracked(() => this.room.setProfile({ name, color }));
    });

    this.tabletop.turnsOnClick = true;
    this.tabletop.flipsByPlace = true;
    followRules(this.tabletop);
    holdCameraKeys();
    fadeRotting();
    offerPlayingTour(() => this._asked() && !this.tabletop.stage() && !this._welcome.isOpening());
  }

  async ngAfterViewInit() {
    this._profile.load(true);

    const { name, color } = this._profile.shown();

    this.room.setProfile({ name, color });
    await this.tabletop.open(this.roomId);
    await enterRoom(this.room, this.reaggie, this.roomId, this._left.signal, tries =>
      this._unanswered.set(tries),
    );
    this._asked.set(true);
  }

  reload() {
    location.reload();
  }

  ngOnDestroy() {
    this._left.abort();
    void this.room.disconnect();
  }
}
