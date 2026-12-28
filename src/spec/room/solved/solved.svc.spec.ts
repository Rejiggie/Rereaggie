import '@angular/compiler';
import { Injector, signal, ɵINJECTOR_SCOPE } from '@angular/core';
import { TabletopService } from 'rejiggie-client/tabletop/tabletop.svc';
import { of } from 'rxjs';
import { rereaggieHome } from '../../../app/home';
import { reaggieRoom } from '../../../app/room/room-store';
import { SolvedService } from '../../../app/room/solved/solved.svc';
import { ReaggieServerService } from '../../../app/server.svc';
import { ReaggieHubService } from '../../../app/transport/transport-reaggie.svc';

jest.mock('@angular/core', () => ({
  ...jest.requireActual('@angular/core'),
  effect: (act: (onCleanup: () => void) => void) => act(() => undefined),
}));
jest.mock('rejiggie-client/while-seen/while-seen', () => ({ whileSeen: () => () => undefined }));

const hosted = [
  { id: 'one', name: 'One', hostName: 'Juno' },
  { id: 'two', name: '', hostName: 'Juno' },
];

describe('SolvedService', () => {
  const endTime = signal<number | undefined>(5);
  const problem = signal<string | undefined>(undefined);
  const transport = signal('outside');
  const rooms = jest.fn(() => of(hosted));

  const enter = (roomId = 'one') =>
    Injector.create({
      providers: [
        { provide: ɵINJECTOR_SCOPE, useValue: 'root' },
        { provide: rereaggieHome, useValue: '/rereaggie/' },
        { provide: ReaggieServerService, useValue: { rooms } },
        { provide: ReaggieHubService, useValue: { roomId, problem } },
        { provide: TabletopService, useValue: { room: { transport } } },
        {
          provide: reaggieRoom,
          useValue: {
            room: () => ({ endTime: endTime() }),
            users: signal([{ id: 1, name: 'Juno', isHost: ['RoomCreator'] }]),
            awards: signal({ favorite: 'Vesper' }),
          },
        },
        SolvedService,
      ],
    }).get(SolvedService);

  beforeEach(() => {
    endTime.set(5);
    problem.set(undefined);
    transport.set('outside');
    rooms.mockClear();
  });

  it('names the awards and the other room of the host', () => {
    const solved = enter();

    expect(solved.favorite()).toBe('Vesper');
    expect(solved.deadweight()).toBe('');
    expect(solved.next()).toEqual({ name: 'two', path: '/rereaggie/two' });
  });

  it('is solved only in a room that ended, that can be shown and that is connected', () => {
    const { solved } = enter();

    expect(solved()).toBe(true);
    problem.set('empty');
    expect(solved()).toBe(false);
    problem.set(undefined);
    transport.set('local');
    expect(solved()).toBe(false);
    transport.set('outside');
    endTime.set(undefined);
    expect(solved()).toBe(false);
  });

  it('looks for no room before the end', () => {
    endTime.set(undefined);

    expect(enter().next()).toBeUndefined();
    expect(rooms).not.toHaveBeenCalled();
  });
});
