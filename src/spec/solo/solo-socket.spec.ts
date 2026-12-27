import { newReaggieRoom, fieldsOf, StagedReaggie } from '../../app/making.m';
import { laid } from '../laid';
import { soloElsewhere, soloRoomOf, soloUnread } from '../../app/solo/solo.m';
import { SoloRoom } from '../../app/solo/solo.s';
import { openSolo } from '../../app/solo/solo-socket';
import { Opcode, encodeJoin, encodePlacements } from '../../app/transport/codec.m';

const settle = async () => {
  for (let turn = 0; turn < 20; turn++) await Promise.resolve();
};

describe('the connection of a room without a server', () => {
  const ownNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  let saved: SoloRoom[];
  let unsaved: number;

  const connect = (room?: SoloRoom, storage: Partial<Record<'open' | 'save', () => Promise<never>>> = {}) => {
    const socket = openSolo(
      {
        open: () => Promise.resolve(room),
        save: (kept: SoloRoom) => {
          saved.push(kept);

          return Promise.resolve();
        },
        ...storage,
      } as never,
      'solo~1',
      () => unsaved++,
    );
    const heard: string[] = [];

    socket.onclose = ({ reason }) => heard.push(reason);

    socket.onmessage = ({ data }) =>
      heard.push(typeof data === 'string' ? (JSON.parse(data) as { type: string }).type : 'binary');

    return { socket, heard };
  };

  const made = () => {
    const staged = [
      { picture: 'front', width: 600, height: 400, pieceTarget: 6, pieceAspect: 1 },
    ] as StagedReaggie[];
    const room = newReaggieRoom();

    return soloRoomOf(
      fieldsOf(room, [laid(3, 2, staged[0])], staged),
      { id: 'solo~1', madeAt: 5, pictures: ['a.png'] },
      () => 0.5,
    );
  };

  const locks = () => {
    const last = new Map<string, Promise<unknown>>();

    return {
      request: (name: string, _: unknown, act: () => Promise<void>) => {
        const before = last.get(name) ?? Promise.resolve();
        let isLate = false;
        const late = new Promise<never>((_resolve, reject) =>
          setTimeout(() => {
            isLate = true;
            reject(new DOMException('', 'TimeoutError'));
          }, 5000),
        );
        const mine = before.then(() => (isLate ? undefined : act()));

        last.set(name, mine);

        return Promise.race([mine, late]);
      },
    };
  };

  beforeEach(() => {
    saved = [];
    unsaved = 0;
    jest.useFakeTimers({ doNotFake: ['queueMicrotask'] });
    Object.defineProperty(globalThis, 'navigator', { value: { locks: locks() }, configurable: true });
  });

  afterEach(() => {
    jest.useRealTimers();

    if (ownNavigator) Object.defineProperty(globalThis, 'navigator', ownNavigator);
  });

  it('lets the player in and keeps what they do, notes too', async () => {
    const { socket, heard } = connect(made());
    let isOpen = false;

    socket.onopen = () => (isOpen = true);
    await settle();
    expect(isOpen).toBe(true);

    socket.send(encodeJoin('solo~1', { name: 'Juno', color: '#112233' } as never));
    await settle();
    expect(heard).toEqual(['me', 'users', 'room', 'ready']);

    jest.advanceTimersByTime(1000);
    saved = [];
    socket.send(encodePlacements(Opcode.Drop, 1, [{ id: 2, x: 700, y: 800 }]));
    expect(saved).toHaveLength(0);
    jest.advanceTimersByTime(1000);
    expect(saved[0].facts.groups.find(({ id }) => id === 2)).toMatchObject({ x: 700, y: 800 });

    socket.send(JSON.stringify({ type: 'chat', message: '/addnote 1 2 30 40 sky;#ffffff;center;1' }));
    socket.close();
    expect(saved.at(-1)?.notes).toMatchObject([{ text: 'sky' }]);
  });

  const join = async (socket: WebSocket) => {
    await settle();
    socket.send(encodeJoin('solo~1', { name: 'Juno', color: '#112233' } as never));
    await settle();
  };

  it('lets only one tab have the room, and the next one once that has let go', async () => {
    const first = connect(made());

    await join(first.socket);

    const second = connect(made());

    await settle();
    jest.advanceTimersByTime(5000);
    await settle();
    expect(second.heard).toEqual([soloElsewhere]);

    saved = [];
    second.socket.close();
    expect(saved).toEqual([]);

    first.socket.close();
    await settle();

    const third = connect(made());

    await join(third.socket);
    expect(third.heard).toContain('ready');
  });

  it('opens the room again only after the last change is kept', async () => {
    let kept = () => undefined as void;
    const first = connect(made(), {
      save: () => new Promise<never>(resolve => (kept = resolve as () => void)),
    });

    await join(first.socket);
    first.socket.close();

    const open = jest.fn(() => Promise.reject(new Error('storage')));

    connect(made(), { open });
    await settle();
    expect(open).not.toHaveBeenCalled();

    kept();
    await settle();
    expect(open).toHaveBeenCalled();
  });

  it('says once that nothing is kept', async () => {
    const { socket } = connect(made(), { save: () => Promise.reject(new Error('full')) });

    await join(socket);
    jest.advanceTimersByTime(1000);
    await settle();
    expect(unsaved).toBe(1);

    socket.send(encodePlacements(Opcode.Drop, 1, [{ id: 2, x: 700, y: 800 }]));
    jest.advanceTimersByTime(1000);
    await settle();
    expect(unsaved).toBe(1);
  });

  it('tells a room it cannot read from one that is gone', async () => {
    const { heard } = connect(undefined, { open: () => Promise.reject(new Error('storage')) });

    await settle();
    expect(heard).toEqual([soloUnread]);
  });

  it('says so when the browser no longer has the room', async () => {
    const { heard } = connect();

    await settle();
    expect(heard).toEqual(['noroom']);
  });
});
