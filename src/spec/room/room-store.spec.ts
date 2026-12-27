import { ReaggieRoomFacts, ReaggieRoomStore } from '../../app/room/room-store';

describe('the title of a room', () => {
  const named = (name: string) => ({ name }) as ReaggieRoomFacts;

  it('is unknown until the room itself has come in, also after another room', () => {
    const store = new ReaggieRoomStore();

    store.enter('first');
    store.room.set(named('Quiet harbor'));

    expect(store.titleOf('first')).toBe('Quiet harbor');
    expect(store.titleOf('second')).toBeUndefined();

    store.enter('second');

    expect(store.titleOf('second')).toBeUndefined();

    store.room.set(named('Loud harbor'));

    expect(store.titleOf('second')).toBe('Loud harbor');
  });

  it('is the address of a room without a name', () => {
    const store = new ReaggieRoomStore();

    store.enter('first');
    store.room.set(named(''));

    expect(store.titleOf('first')).toBe('first');
  });
});
