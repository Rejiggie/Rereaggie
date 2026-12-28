import { Component, inject, linkedSignal, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { FaIconLibrary, FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { faCube, faSquarePlus } from '@fortawesome/free-solid-svg-icons';
import { InputTextModule } from '@openng/optimus-ui/inputtext';
import { TabsModule } from '@openng/optimus-ui/tabs';
import { distinctUntilChanged, map, skip } from 'rxjs';
import { MascotsService } from 'rejiggie-client/mascots/mascots.svc';
import { FooterComponent } from 'rejiggie-client/pages/lobby/footer/footer.cmp';
import { FrontPageComponent } from 'rejiggie-client/pages/lobby/front-page/front-page.cmp';
import { RoomListComponent } from 'rejiggie-client/pages/lobby/room-list/room-list.cmp';
import { SeasonBannerComponent } from 'rejiggie-client/season/season-banner/season-banner.cmp';
import { ReaggieRoomListing } from './room-listing';
import { reaggieLobbyServices } from './lobby-services';
import { keyLimit } from '../making.m';
import { reaggieGate } from '../gate';
import { reaggieCounts, reaggieFront } from '../reaggie-front';
import { showTabTitle } from '../tab-title';
import { SiteAnnouncementComponent } from './site-announcement/site-announcement.cmp';
import { WarnedComponent } from '../warned/warned.cmp';
import { NewJiggieRoomComponent } from './new-jiggie-room/new-jiggie-room.cmp';

@Component({
  templateUrl: './jiggie-lobby.p.html',
  styleUrl: './jiggie-lobby.p.scss',
  providers: [reaggieFront, reaggieLobbyServices],
  imports: [
    FontAwesomeModule,
    FooterComponent,
    FormsModule,
    FrontPageComponent,
    InputTextModule,
    NewJiggieRoomComponent,
    RoomListComponent,
    SeasonBannerComponent,
    SiteAnnouncementComponent,
    TabsModule,
    WarnedComponent,
  ],
  host: { '[style.--j-banner.px]': 'banner()?.height() ?? 0' },
})
export class JiggieLobbyPage {
  private readonly _route = inject(ActivatedRoute);
  private readonly _router = inject(Router);

  readonly keyLimit = keyLimit;
  readonly mascots = inject(MascotsService);
  readonly banner = viewChild(SeasonBannerComponent);
  readonly list = viewChild(RoomListComponent);
  readonly isListAnswered = inject(ReaggieRoomListing).isAnswered;
  readonly refused = inject(reaggieGate).refused;

  readonly tab = toSignal(
    this._route.fragment.pipe(map(fragment => (fragment === 'new' ? fragment : 'rooms'))),
    {
      initialValue: 'rooms',
    },
  );

  /** A tab's content asks the server something as soon as it is there, so it waits for its first visit. */
  readonly opened = linkedSignal<string, ReadonlySet<string>>({
    source: this.tab,
    computation: (tab, before) => new Set([...(before?.value ?? []), tab]),
  });

  readonly typedKey = signal(this._route.snapshot.queryParamMap.get('key') ?? '');

  readonly counts = inject(reaggieCounts);

  constructor() {
    inject(FaIconLibrary).addIcons(faCube, faSquarePlus);
    showTabTitle();

    this._route.queryParamMap
      .pipe(
        map(params => params.get('key') ?? ''),
        distinctUntilChanged(),
        skip(1),
        takeUntilDestroyed(),
      )
      .subscribe(key => {
        this.typedKey.set(key);
        this.list()?.load();
      });
  }

  onTab(tab: string | number | undefined) {
    void this._router.navigate([], {
      relativeTo: this._route,
      fragment: tab === 'rooms' ? undefined : `${tab}`,
      queryParamsHandling: 'preserve',
      replaceUrl: true,
    });
  }

  showKey() {
    void this._router.navigate([], {
      relativeTo: this._route,
      queryParams: { key: this.typedKey().trim() || null },
    });
  }
}
