import { HashLocationStrategy, LocationStrategy } from '@angular/common';
import {
  type EnvironmentProviders,
  Injector,
  LOCALE_ID,
  type Provider,
  inject,
  provideAppInitializer,
} from '@angular/core';
import { takeClone } from 'rejiggie-client/clone-room/take-clone';
import { loreSource } from 'rejiggie-client/pages/lore/lore-source';
import { cellCounter } from 'rejiggie-client/tabletop/cut/cell-counter';
import { provideRejiggie } from 'rejiggie-client/provide-rejiggie';
import { SeasonService } from 'rejiggie-client/season/season.svc';
import { SiteLineService } from 'rejiggie-client/services/site-line.svc';
import { ReaggieAddress } from './address.m';
import { theirLore } from './comics/their-lore';
import { reaggieCredentials } from './credentials';
import { startCounter } from './cut/counter';
import { rereaggieHome } from './home';
import { reaggieAddress, reaggieLive, reaggieOrigin } from './origin';
import type { ReaggieDraftService } from './new-room-draft.svc';
import { appRoutes } from './routes';
import { seasons } from './seasons';
import { takeTheirs } from './theirs';

const silentLine: Pick<SiteLineService, 'start' | 'followRooms'> = {
  start: hearSeasons => hearSeasons(seasons),
  followRooms: () => () => undefined,
};

function originOfRooms(): string {
  const named = document.querySelector<HTMLMetaElement>('meta[name="reaggie-origin"]')?.content;

  return named && URL.canParse(named) ? new URL(named).origin : location.origin;
}

export const providers: (Provider | EnvironmentProviders)[] = [
  provideRejiggie({ routes: appRoutes }),
  provideAppInitializer(() => takeTheirs(inject(reaggieCredentials))),
  provideAppInitializer(() => inject(SeasonService).start()),
  { provide: LocationStrategy, useClass: HashLocationStrategy },
  { provide: LOCALE_ID, useFactory: () => document.documentElement.lang },
  { provide: SiteLineService, useValue: silentLine },
  { provide: loreSource, useValue: theirLore },
  { provide: cellCounter, useValue: startCounter },
  {
    provide: takeClone,
    useFactory: () => {
      const injector = inject(Injector);

      return async (clone: ReaggieDraftService['copied']) => {
        const { ReaggieDraftService: Draft } = await import('./new-room-draft.svc');

        injector.get(Draft).copied = clone;
      };
    },
  },
  { provide: rereaggieHome, useValue: '/' },
  { provide: reaggieLive, useValue: true },
  { provide: reaggieOrigin, useFactory: originOfRooms },
  {
    provide: reaggieAddress,
    useFactory: () => {
      const origin = inject(reaggieOrigin);

      return new ReaggieAddress(origin, new URL(origin).host, document.baseURI);
    },
  },
];
