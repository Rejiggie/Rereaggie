import { InjectionToken, Provider, Signal, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  faCode,
  faCommentDots,
  faComments,
  faDice,
  faEnvelope,
  faHardDrive,
  faHashtag,
  faPuzzlePiece,
  faUser,
} from '@fortawesome/free-solid-svg-icons';
import { EMPTY, Observable, catchError, switchMap } from 'rxjs';
import { front, Front } from 'rejiggie-client/front/front';
import { whileSeen } from 'rejiggie-client/while-seen/while-seen';
import { feedbackRoom, ownCode, theirChat, theirCode, theirContact, theirNews } from './contact';
import { freeSpaceOf } from './free-space.m';
import { rereaggieHome, roomPath } from './home';
import { installLinks } from './install/install-links';
import { injectOtherWay } from './install/other-way';
import { ReaggieCounts, ReaggieServerService } from './server.svc';
import { theirSite } from './their-site';
import { WelcomeService } from './welcome/welcome.svc';

const countAgainMs = 30_000;

export const reaggieCounts = new InjectionToken<Signal<ReaggieCounts | undefined>>('reaggieCounts');

export const reaggieFront: Provider[] = [
  {
    provide: reaggieCounts,
    useFactory: () => {
      const server = inject(ReaggieServerService);
      const looks = new Observable<void>(looked => {
        looked.next();

        return whileSeen(countAgainMs, () => looked.next());
      });

      return toSignal(looks.pipe(switchMap(() => server.counts().pipe(catchError(() => EMPTY)))));
    },
  },
  {
    provide: front,
    useFactory: (): Front => {
      const home = inject(rereaggieHome);
      const counts = inject(reaggieCounts);
      const welcome = inject(WelcomeService);
      const otherWay = injectOtherWay();
      const isBesideRejiggie = home !== '/';
      const code = $localize`:@@footer.code:Code`;
      const groups = computed((): Front['groups'] => [
        {
          name: 'Re:reaggie',
          links: [
            { href: ownCode, icon: faCode, label: code },
            welcome.link,
            {
              path: roomPath(home, feedbackRoom),
              icon: faCommentDots,
              label: $localize`:@@feedback.room:Feedback room`,
            },
            ...otherWay,
            ...installLinks(),
          ],
        },
        {
          name: 'Reaggie',
          links: [
            { href: theirSite, icon: faPuzzlePiece, label: 'jiggie.fun' },
            { href: theirCode, icon: faCode, label: code },
            {
              href: `mailto:${theirContact}`,
              icon: faEnvelope,
              label: $localize`:@@footer.contact:Contact`,
            },
            { href: theirNews, icon: faHashtag, label: 'X' },
            { href: theirChat, icon: faComments, label: 'Discord' },
          ],
        },
      ]);

      return {
        home,
        rules: roomPath(home, 'rules'),
        lore: roomPath(home, 'lorecomics'),
        links: [
          { path: roomPath(home, 'account'), icon: faUser, label: $localize`:@@accountPage.title:Account` },
          {
            path: roomPath(home, 'puzzles'),
            icon: faHardDrive,
            label: $localize`:@@jiggieSolo.title:My puzzles`,
          },
          { path: roomPath(home, 'bingo'), icon: faDice, label: $localize`:@@footer.bingo:Bingo` },
        ],
        get groups() {
          return groups();
        },
        isTheirs: true,
        own: isBesideRejiggie ? '/' : undefined,
        figures: computed(() => {
          const { active, unique_players: players = 0, freespace } = counts() ?? {};

          return active === undefined
            ? undefined
            : { rooms: active, players, freeSpace: freeSpaceOf(freespace) };
        }),
        contact: signal(theirContact),
      };
    },
  },
];
