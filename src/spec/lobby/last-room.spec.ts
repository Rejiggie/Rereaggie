import {
  keepLastRoom,
  keepUnmadeRoom,
  lastRoom,
  unmadeRoom,
} from '../../app/lobby/new-jiggie-room/last-room';
import { newReaggieRoom } from '../../app/making.m';
import { settingsOf, withPieces, withSettings } from '../../app/new-room-settings.m';

describe('the form for a new room', () => {
  const staged = [{ pieceTarget: 48, pieceAspect: 1, width: 800, height: 600 }];

  beforeEach(() => {
    const storage = () => {
      const held = new Map<string, string>();

      return {
        getItem: (key: string) => held.get(key) ?? null,
        setItem: (key: string, value: string) => void held.set(key, value),
        removeItem: (key: string) => void held.delete(key),
      };
    };

    Object.assign(globalThis, { localStorage: storage(), sessionStorage: storage() });
  });

  it('has no settings of a last room in a browser that never made one', () => {
    expect(lastRoom()).toBeUndefined();

    localStorage.setItem('rejiggie-reaggie-last-settings', '[]');
    expect(lastRoom()).toBeUndefined();
  });

  it('comes back as it was left, apart from the last room, until the room is made', () => {
    keepLastRoom({ pieces: 24 });
    expect(unmadeRoom()).toBeUndefined();

    keepUnmadeRoom({ pieces: 60 });
    expect([unmadeRoom(), lastRoom()]).toEqual([{ pieces: 60 }, { pieces: 24 }]);

    keepUnmadeRoom(undefined);
    expect(unmadeRoom()).toBeUndefined();
  });

  it('keeps its choices for the next time, without the name, the address and the password', () => {
    const room = newReaggieRoom();

    keepLastRoom(
      settingsOf(
        {
          ...room,
          name: 'one',
          address: 'two',
          key: 'three',
          tags: ['cats'],
          choices: { rotation: true },
          cut: { ...room.cut, tabSize: 0.12 },
        },
        staged,
      ),
    );

    expect(JSON.stringify(lastRoom())).not.toMatch(/one|two|three/);

    const next = withSettings(newReaggieRoom(), lastRoom()!);

    expect(next).toMatchObject({ name: '', address: '', key: '', tags: ['cats'], cut: { tabSize: 0.12 } });
    expect(next.choices).toMatchObject({ rotation: true, listable: false });
    expect(withPieces([{ ...staged[0], pieceTarget: 10 }], lastRoom()!)[0].pieceTarget).toBe(48);
  });
});
