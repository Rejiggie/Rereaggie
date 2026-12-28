import { DOCUMENT } from '@angular/common';
import { FactoryProvider, Injector, runInInjectionContext } from '@angular/core';
import { LayoutService } from 'rejiggie-client/layout/layout.svc';
import { PointerNotes } from 'rejiggie-client/pointer-note/pointer-note.svc';
import { roomLimits, RoomLimits } from 'rejiggie-client/room-panels/room-limits';
import { TabletopService } from 'rejiggie-client/tabletop/tabletop.svc';
import { ConnectionService } from 'rejiggie-client/tabletop/transport/connection.svc';
import { reaggieCredentials } from '../../app/credentials';
import { FollowService } from '../../app/follow/follow.svc';
import { rereaggieHome } from '../../app/home';
import { reaggiePageServices } from '../../app/room/page-services';
import { RoomPicturesService } from '../../app/room/pictures/room-pictures.svc';
import { ReaggieRoomFacts, ReaggieRoomStore, reaggieRoom } from '../../app/room/room-store';
import { ReaggieUser } from '../../app/transport/frames.s';
import { ReaggieHubService } from '../../app/transport/transport-reaggie.svc';
import { isTheirSite } from '../../app/their-site';

jest.mock('rejiggie-client/board-fun/fun-rows', () => ({
  injectStowedFunRows: () => () => ['bugs', 'chuu', 'lick'].map(id => ({ id })),
}));

const room = (over: Partial<ReaggieRoomFacts> = {}) =>
  ({ sets: [], juke: true, ...over }) as unknown as ReaggieRoomFacts;
const user = (id: number, over: Partial<ReaggieUser> = {}) =>
  ({ id, name: `p${id}`, color: '#fff', ...over }) as ReaggieUser;

const zone = {
  label: 'yes',
  region: [
    [0, 0],
    [1, 1],
  ] as const,
};

describe('what a player finds in a room of theirs', () => {
  let store: ReaggieRoomStore;
  let limits: RoomLimits;
  let said: string[];
  let hasActions: boolean;

  beforeEach(() => {
    said = [];
    hasActions = true;
    store = new ReaggieRoomStore();
    store.roomId.set('tea');
    store.room.set(room());
    store.users.set([user(1), user(2, { hasToken: true })]);
    store.me.set(1);

    const provider = reaggiePageServices.find(
      found => (found as FactoryProvider).provide === roomLimits,
    ) as FactoryProvider;
    const injector = Injector.create({
      providers: [
        { provide: reaggieRoom, useValue: store },
        { provide: LayoutService, useValue: { isHidden: () => !hasActions } },
        { provide: rereaggieHome, useValue: '/' },
        { provide: reaggieCredentials, useValue: { hasReported: () => false } },
        { provide: FollowService, useValue: { isPossible: true } },
        { provide: RoomPicturesService, useValue: { isBusy: () => false, isCloning: () => false } },
        { provide: isTheirSite, useValue: false },
        { provide: PointerNotes, useValue: {} },
        { provide: ReaggieHubService, useValue: { ready: true, say: (line: string) => said.push(line) } },
        { provide: TabletopService, useValue: {} },
        { provide: ConnectionService, useValue: { areas: () => [] } },
        {
          provide: DOCUMENT,
          useValue: {
            baseURI: 'https://puzzles.test/rereaggie/',
            addEventListener: () => undefined,
            removeEventListener: () => undefined,
          },
        },
      ],
    });

    limits = runInInjectionContext(injector, () => provider.useFactory() as RoomLimits);
  });

  const download = () => limits.menuEntries()[1].reason;
  const labels = (playerId: string) => limits.playerEntries(playerId).map(({ label }) => label);

  it('has a link to the page itself, but not in a room for one', () => {
    expect(limits.link?.()).toBe('https://puzzles.test/rereaggie/#/tea');

    store.roomId.set('solo~1');
    expect(limits.link?.()).toBe('');
  });

  it('is cloned from the row above the one for its pictures', () => {
    expect(limits.menuEntries().map(({ label }) => label)).toEqual(['Download the pictures', 'Clone room']);
  });

  it('has the replay once the puzzle is solved, and before that for who may roll back', () => {
    expect(limits.entries().history).toBe('Once the puzzle is solved.');

    store.users.set([user(1, { isHost: ['Rollback'] })]);
    expect(limits.entries().history).toBeUndefined();

    store.users.set([user(1)]);
    store.room.set(room({ endTime: 5 }));
    expect(limits.entries().history).toBeUndefined();
  });

  it('has a row to start a poll for who may, and to close the one that runs', () => {
    const poll = () => limits.actions().find(({ id }) => id === 'poll');

    expect(poll()).toBeUndefined();

    store.users.set([user(1, { isHost: ['Poll'] })]);
    expect(poll()?.label).toBe('New poll');
    poll()?.act();
    expect(store.pollOpen()).toBe(true);

    store.poll.set({ question: 'Tea?', zones: [zone] });
    expect(poll()?.label).toBe('Close poll');
    poll()?.act();
    expect(said).toEqual(['/stoppoll']);
  });

  it('has that row in the menu too while the Actions tile is not there', () => {
    hasActions = false;
    store.users.set([user(1, { isHost: ['Poll'] })]);

    expect(limits.menuEntries()[0].label).toBe('New poll');
  });

  it('dims the room settings without any right', () => {
    expect(limits.entries().settings).toBe('Only the host can change this room.');

    store.users.set([user(1, { isHost: ['SlowMode'] })]);
    expect(limits.entries().settings).toBeUndefined();
  });

  it('says why a room without a jukebox has none', () => {
    const why = () => (limits.entries() as Record<string, string>)['jukebox'];

    expect(why()).toBeUndefined();

    store.room.set(room({ juke: false }));
    expect(why()).toBe('This room has no jukebox.');
  });

  it('says why the panels for company are off in a room for one', () => {
    const entries = () => limits.entries() as Record<string, string>;

    store.roomId.set('solo~1');
    store.room.set(room({ juke: false }));

    for (const panel of ['chat', 'players', 'jukebox', 'helper'])
      expect(entries()[panel]).toBe('Not available when you play alone.');

    expect(entries()['games']).toBeUndefined();
    expect(limits.leftOut()).toEqual(expect.arrayContaining(['settings', 'report']));
  });

  it('gives the pictures of a room without a preview only once it is solved', () => {
    expect(download()).toBe('');

    store.room.set(room({ hidePreview: true } as Partial<ReaggieRoomFacts>));
    expect(download()).toBe('This room has no preview until the puzzle is solved.');

    store.room.set(room({ hidePreview: true, endTime: 5 } as Partial<ReaggieRoomFacts>));
    expect(download()).toBe('');
  });

  it('offers to follow and to mute another player to who has an account for it', () => {
    expect(labels('r2')).toEqual(['Follow']);
    expect(labels('r1')).toEqual([]);

    store.users.set([user(1, { hasToken: true }), user(2)]);
    expect(labels('r2')).toEqual(['Mute in every room…']);
  });

  it('has no action of its own in a room without a jukebox that does not rot', () => {
    store.room.set(room({ juke: false }));
    expect(limits.actions()).toEqual([]);
  });

  it('has the rows for bugs, chuu and lick where there is a jukebox, and not in a room for one', () => {
    const rows = () => limits.actions().map(({ id }) => id);

    expect(rows()).toEqual(['bugs', 'chuu', 'lick']);

    store.roomId.set('solo~1');
    expect(rows()).toEqual([]);
  });
});
