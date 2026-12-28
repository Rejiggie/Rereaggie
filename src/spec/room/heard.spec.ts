import '@angular/compiler';
import { Injector, WritableSignal, runInInjectionContext, signal } from '@angular/core';
import { TabletopService } from 'rejiggie-client/tabletop/tabletop.svc';
import { LayoutService } from 'rejiggie-client/layout/layout.svc';
import { injectStowedPollRow } from '../../app/room/actions/board-actions';
import { FollowRequestsComponent } from '../../app/room/follow-requests/follow-requests.cmp';
import { injectHeard } from '../../app/room/heard';
import { injectTableSize } from '../../app/room/table-size';
import { reaggieRoom } from '../../app/room/room-store';
import { ReaggieHubService } from '../../app/transport/transport-reaggie.svc';

describe('what is pressed while the line is gone', () => {
  let ready: boolean;
  let said: string[];
  let askedAway: jest.Mock;
  let injector: Injector;
  let followRequests: WritableSignal<{ id: string; from: number; events: number }[]>;

  beforeEach(() => {
    ready = false;
    said = [];
    askedAway = jest.fn();
    followRequests = signal([{ id: '4', from: 2, events: 1 }]);
    injector = Injector.create({
      providers: [
        { provide: TabletopService, useValue: { room: { askedAway: { set: askedAway } } } },
        { provide: LayoutService, useValue: { isHidden: () => true } },
        {
          provide: reaggieRoom,
          useValue: {
            rights: () => new Set(['Poll']),
            roomId: () => 'boats',
            poll: () => ({ zones: [{}] }),
            followRequests,
            users: () => [],
          },
        },
        {
          provide: ReaggieHubService,
          useValue: {
            get ready() {
              return ready;
            },
            say: (line: string) => said.push(line),
            replica: {
              board: { width: 100, height: 100 },
              room: { boardWidth: 10, boardHeight: 10 },
              toRoom: (x: number, y: number) => ({ x, y }),
            },
          },
        },
      ],
    });
  });

  it('is said to work online only', () => {
    const isHeard = runInInjectionContext(injector, injectHeard);

    expect(isHeard()).toBe(false);
    expect(askedAway).toHaveBeenCalledTimes(1);

    ready = true;

    expect(isHeard()).toBe(true);
    expect(askedAway).toHaveBeenCalledTimes(1);
  });

  it('does not send a new size of the table', () => {
    const table = runInInjectionContext(injector, injectTableSize);
    const size = { left: 0, top: 0, width: 50, height: 50 };

    table.save(size);

    expect(said).toEqual([]);

    ready = true;
    table.save(size);

    expect(said).toEqual(['/grow 40 40']);
  });

  it('does not close a poll', () => {
    const rows = runInInjectionContext(injector, injectStowedPollRow);

    rows()[0].act();

    expect(said).toEqual([]);
    expect(askedAway).toHaveBeenCalled();

    ready = true;
    rows()[0].act();

    expect(said).toEqual(['/stoppoll']);
  });

  it('keeps a request to follow that could not be accepted', () => {
    const requests = runInInjectionContext(injector, () => new FollowRequestsComponent());

    requests.answer('4', true);

    expect(followRequests()).toHaveLength(1);

    ready = true;
    requests.answer('4', true);

    expect(followRequests()).toEqual([]);
    expect(said).toEqual(['/acceptfollowrequest 4']);
  });
});
