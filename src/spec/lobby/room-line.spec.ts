import '@angular/compiler';
import { DOCUMENT, Injector, runInInjectionContext } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { Observable, of, throwError } from 'rxjs';
import { RoomChanges } from 'rejiggie-client/shapes/room.s';
import { ReaggieRoomLine } from '../../app/lobby/room-line';
import { ReaggieRoomListing } from '../../app/lobby/room-listing';

describe('ReaggieRoomLine', () => {
  const page = { visibilityState: 'visible', turn: () => undefined as void };
  const route = { snapshot: { fragment: null as string | null } };
  let asked: number;
  let answer: () => Observable<unknown[]>;
  let heard: RoomChanges[];
  let stop: () => void;

  const wait = (seconds: number) => {
    asked = 0;
    jest.advanceTimersByTime(seconds * 1000);

    return asked;
  };
  const look = (visibilityState: string) => {
    page.visibilityState = visibilityState;
    page.turn();
  };

  beforeEach(() => {
    jest.useFakeTimers();
    page.visibilityState = 'visible';
    route.snapshot.fragment = null;
    heard = [];
    asked = 0;
    answer = () => of([{ url: 'reaggie/one' }]);

    const injector = Injector.create({
      providers: [
        {
          provide: DOCUMENT,
          useValue: {
            get visibilityState() {
              return page.visibilityState;
            },
            addEventListener: (_: string, turn: () => void) => (page.turn = turn),
            removeEventListener: () => (page.turn = () => undefined),
          },
        },
        { provide: ActivatedRoute, useValue: route },
        {
          provide: ReaggieRoomListing,
          useValue: {
            totals: () => ({ active: 0, players: 0, hiddenNsfw: 4 }),
            listed: () => {
              asked++;

              return answer();
            },
          },
        },
      ],
    });
    const line = runInInjectionContext(injector, () => new ReaggieRoomLine());

    stop = line.followRooms(true, 'asked', changes => heard.push(changes));
  });

  afterEach(() => {
    stop();
    jest.useRealTimers();
  });

  it('asks again every 10 seconds while somebody looks', () => {
    expect(wait(9)).toBe(0);
    expect(wait(21)).toBe(3);
    expect(heard).toHaveLength(3);
    expect(heard[0]).toMatchObject({
      whole: true,
      totals: { hiddenNsfw: 4 },
      rooms: [{ url: 'reaggie/one' }],
    });
  });

  it('asks nothing in the background, and at once on coming back after a while', () => {
    look('hidden');

    expect(wait(300)).toBe(0);

    look('visible');

    expect(wait(1)).toBe(1);

    look('hidden');
    look('visible');

    expect(wait(8)).toBe(0);
  });

  it('asks nothing under another tab of the page', () => {
    route.snapshot.fragment = 'new';

    expect(wait(300)).toBe(0);
  });

  it('waits longer each time the server gives no answer, up to eight minutes', () => {
    answer = () => throwError(() => new Error('no answer'));

    expect(wait(10)).toBe(1);
    expect(wait(19)).toBe(0);
    expect(wait(1)).toBe(1);
    expect(wait(39)).toBe(0);
    expect(wait(1)).toBe(1);
    expect(wait(80 + 160 + 320 + 480 + 480)).toBe(5);

    answer = () => of([]);

    expect(wait(480)).toBe(1);
    expect(wait(10)).toBe(1);
  });

  it('asks no more once stopped', () => {
    stop();

    expect(wait(300)).toBe(0);
  });
});
