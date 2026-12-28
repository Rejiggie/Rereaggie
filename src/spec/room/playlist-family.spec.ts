import '@angular/compiler';
import { Injector, runInInjectionContext } from '@angular/core';
import { playlistFamily } from '../../app/room/playlist-family';
import { ReaggieRoomStore, reaggieRoom } from '../../app/room/room-store';

describe('a song that is being fetched', () => {
  it('is forgotten when the room comes in anew, as nothing more is heard of it', () => {
    const family = runInInjectionContext(
      Injector.create({ providers: [{ provide: reaggieRoom, useValue: new ReaggieRoomStore() }] }),
      () =>
        playlistFamily({ tell: () => undefined, say: () => undefined } as unknown as Parameters<
          typeof playlistFamily
        >[0]),
    );
    const fetched = () => family.state?.(false).jukebox?.fetched;

    family.texts?.['proc']({ type: 'proc', code: '<progress max="100" value="60"></progress>' });
    expect(fetched()).toBe(60);

    family.adopt?.({ ext: {} } as unknown as Parameters<NonNullable<typeof family.adopt>>[0]);
    expect(fetched()).toBeUndefined();
  });
});

describe('the points of a player', () => {
  it('are told where the room has a jukebox, so that no coin stands in another', () => {
    const told: unknown[] = [];
    const store = new ReaggieRoomStore();
    const family = runInInjectionContext(
      Injector.create({ providers: [{ provide: reaggieRoom, useValue: store }] }),
      () =>
        playlistFamily({
          tell: (_event: string, balance: unknown) => told.push(balance),
        } as unknown as Parameters<typeof playlistFamily>[0]),
    );
    const points = (juke: boolean) => {
      store.room.set({ sets: [], juke } as unknown as ReturnType<typeof store.room>);
      family.texts?.['points']({ type: 'points', qty: 7 });
    };

    points(false);
    expect(told).toEqual([]);

    points(true);
    expect(told).toEqual([7]);
  });
});
