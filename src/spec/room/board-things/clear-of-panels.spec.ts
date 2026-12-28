import '@angular/compiler';
import { DestroyRef, Injector, runInInjectionContext, signal, ɵINJECTOR_SCOPE } from '@angular/core';
import { LayoutService } from 'rejiggie-client/layout/layout.svc';
import { SoundService } from 'rejiggie-client/sound/sound.svc';
import { TabletopService } from 'rejiggie-client/tabletop/tabletop.svc';
import { BoardThingsComponent } from '../../../app/room/board-things/board-things.cmp';
import { reaggieRoom } from '../../../app/room/room-store';
import { ReaggieHubService } from '../../../app/transport/transport-reaggie.svc';

const rendered: (() => void)[] = [];
let found: unknown;

jest.mock('@angular/core', () => ({
  ...jest.requireActual<object>('@angular/core'),
  effect: jest.fn(),
  afterRenderEffect: (run: () => void) => rendered.push(run),
  viewChild: Object.assign(() => () => found, { required: () => () => found }),
}));

const tiles = [
  { x: 16, y: 16, w: 40, h: 40 },
  { x: 334, y: 16, w: 40, h: 40 },
  { x: 16, y: 68, w: 250, h: 40 },
  { x: 16, y: 120, w: 193, h: 40 },
];

const make = <T>(type: new () => T, providers: { provide: unknown; useValue: unknown }[]): T => {
  const injector = Injector.create({
    providers: [
      { provide: ɵINJECTOR_SCOPE, useValue: 'root' },
      { provide: DestroyRef, useValue: { onDestroy: () => () => undefined } },
      ...providers,
    ],
  });

  return runInInjectionContext(injector, () => new type());
};

describe('the question of a poll', () => {
  it('lies under every row of panels in its way', () => {
    const asked = {
      style: { top: '' },
      getBoundingClientRect: () => ({ left: 0, right: 390, top: 80, height: 40 }),
    };

    found = { nativeElement: asked };
    rendered.length = 0;
    make(BoardThingsComponent, [
      {
        provide: reaggieRoom,
        useValue: { poll: signal({ question: 'Tea?', zones: [{}] }), room: signal(undefined) },
      },
      { provide: LayoutService, useValue: { panelRects: signal(tiles) } },
      { provide: ReaggieHubService, useValue: {} },
      { provide: SoundService, useValue: {} },
      { provide: TabletopService, useValue: {} },
    ]);
    rendered.forEach(run => run());

    expect(asked.style.top).toBe('172px');
  });
});
