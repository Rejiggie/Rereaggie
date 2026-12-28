import '@angular/compiler';
import { DestroyRef, Injector, runInInjectionContext, signal, ɵINJECTOR_SCOPE } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { FaIconLibrary } from '@fortawesome/angular-fontawesome';
import { LayoutService } from 'rejiggie-client/layout/layout.svc';
import { ProfileService } from 'rejiggie-client/player/profile.svc';
import { roomLimits } from 'rejiggie-client/room-panels/room-limits';
import { ScratchCardService } from 'rejiggie-client/scratch-card/scratch-card.svc';
import { TabletopService } from 'rejiggie-client/tabletop/tabletop.svc';
import { NEVER } from 'rxjs';
import { reaggieCredentials } from '../../app/credentials';
import { reaggieGate } from '../../app/gate';
import { rereaggieHome } from '../../app/home';
import { reaggieAddress, reaggieLive } from '../../app/origin';
import { JiggiePage } from '../../app/room/jiggie.p';
import { reaggieRoom } from '../../app/room/room-store';
import { ReaggieHubService } from '../../app/transport/transport-reaggie.svc';
import { WelcomeService } from '../../app/welcome/welcome.svc';

jest.mock('@angular/core', () => ({
  ...jest.requireActual<object>('@angular/core'),
  effect: jest.fn(),
  viewChild: jest.fn(),
}));
jest.mock('rejiggie-client/late-dialog/late-dialog', () => ({ LateDialog: jest.fn() }));
jest.mock('rejiggie-client/tabletop/follow-rules', () => ({ followRules: jest.fn() }));
jest.mock('rejiggie-client/tour/playing', () => ({ offerPlayingTour: jest.fn() }));
jest.mock('../../app/room/camera/camera-keys', () => ({ holdCameraKeys: jest.fn() }));
jest.mock('../../app/room/rot/rot', () => ({ fadeRotting: jest.fn() }));
jest.mock('../../app/tab-title', () => ({ showTabTitle: jest.fn() }));

describe('a room that lost its line', () => {
  const transport = signal('outside');
  const said = signal('');
  let page: JiggiePage;

  beforeEach(() => {
    transport.set('outside');
    said.set('');

    const injector = Injector.create({
      providers: [
        { provide: ɵINJECTOR_SCOPE, useValue: 'root' },
        { provide: DestroyRef, useValue: { onDestroy: () => () => undefined } },
        { provide: TabletopService, useValue: { room: { transport, take: jest.fn() } } },
        { provide: ReaggieHubService, useValue: { said } },
        {
          provide: LayoutService,
          useValue: { areaInRow: signal(true), gamesInRow: signal(true), labels: {} },
        },
        { provide: ProfileService, useValue: {} },
        { provide: ScratchCardService, useValue: {} },
        { provide: FaIconLibrary, useValue: { addIcons: jest.fn() } },
        { provide: reaggieGate, useValue: { refused: signal('') } },
        { provide: reaggieLive, useValue: false },
        { provide: rereaggieHome, useValue: '/' },
        { provide: reaggieAddress, useValue: { isTheirSite: false } },
        { provide: reaggieCredentials, useValue: {} },
        {
          provide: reaggieRoom,
          useValue: { reportAsked: NEVER, muteAsked: NEVER, followAsked: NEVER },
        },
        { provide: roomLimits, useValue: {} },
        { provide: WelcomeService, useValue: { isOpening: signal(false) } },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: new Map([['room', 'r']]) } } },
      ],
    });

    page = runInInjectionContext(injector, () => new JiggiePage());
  });

  const open = () => (page as unknown as { _asked: { set(asked: boolean): void } })._asked.set(true);

  it('leaves the table in view for a room that was open', () => {
    open();
    transport.set('local');

    expect(page.screened()).toBe(false);
  });

  it('takes the whole screen for a room that was never open, or for what is said at the door', () => {
    transport.set('local');

    expect(page.screened()).toBe(true);

    open();
    said.set('Full');

    expect(page.screened()).toBe(true);
  });
});
