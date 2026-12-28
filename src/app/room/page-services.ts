import { faCopy, faDownload } from '@fortawesome/free-solid-svg-icons';
import { DOCUMENT, Injectable, Provider, computed, inject } from '@angular/core';
import { Observable, from, map, of } from 'rxjs';
import { TranslationService } from 'rejiggie-client/chat/translation/translation.svc';
import { WhispersService } from 'rejiggie-client/chat/whispers/whispers.svc';
import { indexOf, MessagePart, partsOf } from 'rejiggie-client/emote/emote.m';
import { EmoteService } from 'rejiggie-client/emote/emote.svc';
import { endSource } from 'rejiggie-client/end-card/end-source';
import { type OpenRooms, openRooms } from 'rejiggie-client/end-card/open-rooms';
import { songAddress } from 'rejiggie-client/jukebox/song-address';
import { songDetails } from 'rejiggie-client/jukebox/song-details';
import { HiddenPicturesService } from 'rejiggie-client/player/hidden-pictures.svc';
import { PlayerPicturesService } from 'rejiggie-client/player/pictures.svc';
import { ProfileService } from 'rejiggie-client/player/profile.svc';
import { ReportsService } from 'rejiggie-client/report-room/reports.svc';
import { roomLimits, RoomLimits } from 'rejiggie-client/room-panels/room-limits';
import { RoomService } from 'rejiggie-client/services/room.svc';
import { RoomMember, Track } from 'rejiggie-client/shapes/hub.s';
import { RoomGrant, RoomHistory, RoomSettings, RoomSummary, SeriesNext } from 'rejiggie-client/shapes/room.s';
import { Outcome } from 'rejiggie-client/shared/shapes';
import { outsideTable } from 'rejiggie-client/table-resize/outside-table';
import { TabletopService } from 'rejiggie-client/tabletop/tabletop.svc';
import { ConnectionService } from 'rejiggie-client/tabletop/transport/connection.svc';
import { playerIdOf } from '../transport/replica.m';
import { ReaggieHubService } from '../transport/transport-reaggie.svc';
import { feedbackRoom } from '../contact';
import { rereaggieHome, roomPath } from '../home';
import { reaggieCredentials } from '../credentials';
import { type ListedReaggieRoom, summaryOf } from '../listing.m';
import { FollowService } from '../follow/follow.svc';
import { reaggieAddress } from '../origin';
import { ReaggieServerService } from '../server.svc';
import { isSolo } from '../solo/solo.m';
import { isTheirSite } from '../their-site';
import { RoomPicturesService } from './pictures/room-pictures.svc';
import { findSong } from './song-search';
import { asReaggieShows, reaggieEmotesOf } from './emotes.m';
import { JiggieBingoTileComponent } from './jiggie-bingo-tile/jiggie-bingo-tile.cmp';
import { songFileOf } from './playlist.m';
import { JiggieHelpComponent } from './jiggie-help/jiggie-help.cmp';
import { ReaggieProfileService } from './reaggie-profile.svc';
import { ReaggieReportsService } from './reaggie-reports.svc';
import { ReplayService } from './replay/replay.svc';
import { maxLine } from './talk.m';
import { richPartsOf } from './rich-text.m';
import { hostReasons, needsRight } from './host-tools/host-reasons';
import { roomLinkOf } from './room-link.m';
import { reaggieRoom } from './room-store';
import { injectBoardActions, injectStowedPollRow } from './actions/board-actions';
import { injectTableSize } from './table-size';
import { whisperGone } from './whisper-gone';
import { RoomPastService } from './past.svc';
import { flagsAfter, flagsOf, leftOutOf, optionsOf } from './rules.m';
import { SolvedService } from './solved/solved.svc';

@Injectable()
class ReaggieRoomAnswers {
  private readonly _store = inject(reaggieRoom);
  private readonly _tabletop = inject(TabletopService);
  private readonly _desk = inject(ReaggieHubService);
  private readonly _replay = inject(ReplayService);

  get(url: string): Observable<Outcome<RoomSummary>> {
    const room = this._store.room();

    return answer(
      room && {
        url,
        name: room.name || url,
        isMarkedAsNsfw: !!room.nsfw,
        isComplete: !!room.endTime,
        settings: this._tabletop.room.rules(),
        playerCount: this._store.users().length,
        placedPieceCount: 0,
        pieceCount: this._tabletop.pieceCount(),
        isLive: true,
        tags: room.tags ?? [],
      },
    );
  }

  next(): Observable<Outcome<SeriesNext>> {
    return answer<SeriesNext>(undefined);
  }

  grants(): Observable<Outcome<RoomGrant[]>> {
    return answer<RoomGrant[]>([]);
  }

  changeGrants(): Observable<Outcome<RoomGrant[]>> {
    return answer<RoomGrant[]>([]);
  }

  changeSettings(_url: string, settings: RoomSettings): Observable<Outcome<RoomSettings>> {
    const held = flagsOf({ ...this._store.room() });

    this._desk.send(optionsOf(flagsAfter(held, this._tabletop.room.rules(), settings)));

    return answer(settings);
  }

  changeTags(): Observable<Outcome<string[]>> {
    return answer<string[]>([]);
  }

  history(): Observable<Outcome<RoomHistory>> {
    return from(this._replay.read()).pipe(map(result => ({ result }) as Outcome<RoomHistory>));
  }
}

function answer<T>(result: T | undefined): Observable<Outcome<T>> {
  return of({ result } as Outcome<T>);
}

@Injectable()
class ReaggieEmotes {
  private readonly _held = inject(EmoteService, { skipSelf: true });
  private readonly _address = inject(reaggieAddress);

  readonly emotes = computed(() => reaggieEmotesOf(this._held.emotes(), this._address.base));

  private readonly _index = computed(() => indexOf(this.emotes()));

  partsOf(text: string): MessagePart[] {
    return richPartsOf(text, plain => asReaggieShows(partsOf(plain, this._index())));
  }
}

@Injectable()
class ReaggiePictures {
  private readonly _room = inject(ConnectionService);
  private readonly _hidden = inject(HiddenPicturesService);

  avatarOf(playerId: string): string | undefined {
    return this.memberOf(playerId)?.avatar || undefined;
  }

  bannerOf(playerId: string): string | undefined {
    return this.memberOf(playerId)?.banner || undefined;
  }

  private memberOf(playerId: string): RoomMember | undefined {
    const id = playerId || this._room.clientId();

    if (this._hidden.isHidden(id)) return undefined;

    return this._room.members().find(member => member.id === id);
  }
}

@Injectable()
class ReaggieWhispersService extends WhispersService {
  private readonly _transport = inject(TabletopService).room.transport;

  override unreachable(partner: string): string {
    return this._transport() === 'outside' && !this.present(this.deviceOf(partner)) ? whisperGone() : '';
  }
}

export const reaggiePageServices: Provider[] = [
  RoomPastService,
  ReplayService,
  { provide: RoomService, useClass: ReaggieRoomAnswers },
  { provide: ProfileService, useClass: ReaggieProfileService },
  { provide: EmoteService, useClass: ReaggieEmotes },
  { provide: PlayerPicturesService, useClass: ReaggiePictures },
  TranslationService,
  { provide: WhispersService, useClass: ReaggieWhispersService },
  { provide: ReportsService, useClass: ReaggieReportsService },
  { provide: endSource, useClass: SolvedService },
  {
    provide: openRooms,
    useFactory: (): OpenRooms => {
      const server = inject(ReaggieServerService);
      const home = inject(rereaggieHome);
      const listed = (room: ListedReaggieRoom) => summaryOf(room, roomPath(home, room.id).slice(1));

      return () => server.rooms().pipe(map(rooms => rooms.map(listed)));
    },
  },
  {
    provide: roomLimits,
    useFactory: (): RoomLimits => {
      const store = inject(reaggieRoom);
      const home = inject(rereaggieHome);
      const credentials = inject(reaggieCredentials);
      const follow = inject(FollowService);
      const pictures = inject(RoomPicturesService);
      const boardActions = injectBoardActions();
      const pollRow = injectStowedPollRow();
      const page = inject(DOCUMENT).baseURI;
      const isTheirs = inject(isTheirSite);
      const solo = computed(() => isSolo(store.roomId()));
      const notAlone = computed(() =>
        solo() ? $localize`:@@jiggieSolo.notAlone:Not available when you play alone.` : '',
      );

      return {
        leftOut: computed(() => leftOutOf(store.room(), solo())),
        entries: computed(() => {
          const room = store.room();
          const alone = notAlone();
          const settings = store.rights().size ? '' : hostReasons.none;
          const jukebox =
            alone ||
            (room && !room.juke ? $localize`:@@jiggieLimits.noJukebox:This room has no jukebox.` : '');

          return {
            ...(room?.endTime || store.rights().has('Rollback')
              ? {}
              : { history: $localize`:@@jiggieLimits.historyLater:Once the puzzle is solved.` }),
            ...(settings ? { settings } : {}),
            ...(jukebox ? { jukebox } : {}),
            ...(alone ? { chat: alone, players: alone, helper: alone } : {}),
          };
        }),
        bingo: JiggieBingoTileComponent,
        openSettings: () => store.settingsOpen.set(true),
        notReportable: computed(() =>
          (store.room()?.ext as { reported?: unknown } | undefined)?.reported ||
          credentials.hasReported(store.roomId())
            ? $localize`:@@jiggieReport.already:This room has already been reported.`
            : '',
        ),
        openReport: () => store.reportAsked.next(),
        link: computed(() => (solo() ? '' : roomLinkOf(store.roomId(), page, isTheirs))),
        bugReport: roomPath(home, feedbackRoom),
        playerEntries: playerId => {
          const player = store.users().find(({ id }) => playerIdOf(id) === playerId);

          if (!player || player.id === store.me() || solo()) return [];

          const follows = follow.isPossible && store.followable().some(({ id }) => id === player.id);
          const mutes = store.users().some(({ id, hasToken }) => id === store.me() && hasToken);

          return [
            ...(follows
              ? [
                  {
                    label: $localize`:@@jiggieFollow.menu:Follow`,
                    act: () => {
                      store.followed.set(player.id);
                      store.followAsked.next();
                    },
                  },
                ]
              : []),
            ...(mutes
              ? [
                  {
                    label: $localize`:@@jiggieMute.entry:Mute in every room…`,
                    act: () => {
                      store.muted.set(player.id);
                      store.muteAsked.next();
                    },
                  },
                ]
              : []),
          ];
        },
        menuEntries: computed(() => {
          const reason =
            flagsOf({ ...store.room() }).hidePreview && !store.room()?.endTime
              ? $localize`:@@jiggiePictures.hidden:This room has no preview until the puzzle is solved.`
              : '';

          return [
            ...pollRow(),
            {
              label: $localize`:@@jiggiePictures.download:Download the pictures`,
              icon: faDownload,
              reason,
              busy: pictures.isBusy(),
              act: () => void pictures.download(),
            },
            {
              label: $localize`:@@room.clone:Clone room`,
              icon: faCopy,
              reason,
              busy: pictures.isCloning(),
              act: () => pictures.clone(),
            },
          ];
        }),
        help: JiggieHelpComponent,
        actions: boardActions,
        notes: {
          whyNot: computed(() => (store.rights().has('Notes') ? '' : needsRight('Notes'))),
        },
        earlierChapter: $localize`:@@jiggiePast.puzzleAdded:A puzzle was added after this moment.`,
        kickLabel: $localize`:@@jiggieLimits.kick:Kick and block`,
        severalLines: true,
        messageLength: maxLine,
        overview: home,
        newRoom: `${home}#new`,
      };
    },
  },
  { provide: outsideTable, useFactory: injectTableSize },
  { provide: songDetails, useValue: findSong },
  {
    provide: songAddress,
    useFactory: () => {
      const store = inject(reaggieRoom);
      const address = inject(reaggieAddress);

      return ({ videoId }: Track) => address.picture(songFileOf(store.playlist(), videoId) ?? 'none') ?? '';
    },
  },
];
