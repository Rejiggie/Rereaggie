import { helperHeight } from 'rejiggie-client/helper/helper.m';
import { mascotFamily } from '../../app/room/mascot-family';
import { encodeMascotAt } from '../../app/room/mascot.m';

describe('a mascot this player carries', () => {
  const feet = (helperHeight * 0.75) / 2;
  let sent: ArrayBuffer[];
  let family: ReturnType<typeof mascotFamily>;

  beforeEach(() => {
    jest.useFakeTimers();
    sent = [];

    const same = (x: number, y: number) => ({ x, y });

    family = mascotFamily({
      me: 1,
      ready: true,
      replica: { toBoard: same, toRoom: same },
      tell: () => undefined,
      send: (message: ArrayBuffer) => sent.push(message),
    } as unknown as Parameters<typeof mascotFamily>[0]);

    family.sends!.holdHelper!(3, 0, feet);
    sent.length = 0;
  });

  afterEach(() => jest.useRealTimers());

  it('is told of at every move, without waiting', () => {
    for (let x = 1; x <= 20; x++) family.sends!.moveHelper!(3, x, feet);

    expect(sent).toEqual(Array.from({ length: 20 }, (_, at) => encodeMascotAt(0xac, 3, at + 1, 0)));
    expect(jest.getTimerCount()).toBe(0);
  });

  it('is told where she went before she is put down', () => {
    family.sends!.moveHelper!(3, 7, feet);
    family.sends!.dropHelper!(3, 9, feet);
    jest.advanceTimersByTime(100);

    expect(sent).toEqual([encodeMascotAt(0xac, 3, 7, 0), encodeMascotAt(0xad, 3, 9, 0)]);
  });
});

describe('the mascots that were there before this player', () => {
  const same = (x: number, y: number) => ({ x, y });
  let told: string[];
  let states: number;
  let desk: { ready: boolean };
  let family: ReturnType<typeof mascotFamily>;

  const hears = (action: number, x = 0, y = 0) => {
    const view = new DataView(new ArrayBuffer(13));

    view.setUint8(2, action);
    view.setInt16(3, 4, true);
    view.setFloat32(5, x, true);
    view.setFloat32(9, y, true);
    family.opcodes![0xaa]!(view);
  };

  beforeEach(() => {
    jest.useFakeTimers();
    told = [];
    states = 0;
    desk = {
      ready: false,
      me: 1,
      replica: { toBoard: same, toRoom: same },
      tell: (event: string) => told.push(event),
      tellState: () => states++,
    } as unknown as { ready: boolean };
    family = mascotFamily(desk as unknown as Parameters<typeof mascotFamily>[0]);
  });

  afterEach(() => jest.useRealTimers());

  it('come with the state of the room and are not told one by one', () => {
    hears(0);
    hears(3, 100, 100);
    family.texts!['ready']!({ type: 'ready' });
    desk.ready = true;
    jest.runAllTimers();

    expect(told).toEqual([]);
    expect(states).toBe(1);
    expect(family.state!(false).helpers).toEqual([expect.objectContaining({ id: 4, x: 100 })]);

    hears(3, 120, 100);

    expect(told).toEqual(['onHelper']);
  });

  it('ask for no state where there are none', () => {
    family.texts!['ready']!({ type: 'ready' });
    jest.runAllTimers();

    expect(states).toBe(0);
  });
});
