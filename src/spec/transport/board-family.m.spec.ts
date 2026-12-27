import { PiecePlacement } from 'rejiggie-client/shapes/hub.s';
import { boardFamily } from '../../app/transport/board-family.m';
import {
  Opcode,
  encodeFlips,
  encodeGroupIds,
  encodeMerge,
  encodePlacements,
  readFlips,
  readGroupIds,
  readMerge,
  readPlacements,
  encodeTurns,
  readTurns,
} from '../../app/transport/codec.m';
import { ReaggieDesk, ReaggieFamily, ReaggieText } from '../../app/transport/family.s';
import { ReaggieGroup, ReaggieRoom } from '../../app/transport/frames.s';
import { ReaggieReplica } from '../../app/transport/replica.m';

const me = 1;
const other = 2;

function roomWith(change: Partial<ReaggieRoom> = {}): ReaggieRoom {
  return {
    name: 'spec',
    seed: 7,
    boardWidth: 6000,
    boardHeight: 4000,
    jitter: '0.1',
    tabSize: '0.1',
    cornerJitter: '0.1',
    sets: [{ image: 'a.png', width: 1200, height: 800, imageWidth: 600, imageHeight: 400, cols: 3, rows: 2 }],
    groups: Array.from({ length: 6 }, (_, index) => ({
      id: index,
      ids: [index],
      indices: [index],
      set: 0,
      x: 1000 + (index % 3) * 1500,
      y: 1000 + Math.floor(index / 3) * 1500,
    })),
    ...change,
  };
}

describe('the board family', () => {
  let replica: ReaggieReplica;
  let sent: DataView[];
  let said: ReaggieText[];
  let told: [string, ...unknown[]][];
  let family: ReaggieFamily;
  let isReady: boolean;
  let meNow: number;
  let lastHeard: number;
  let lastSilence: { from: number; to: number };

  const open = (change: Partial<ReaggieRoom> = {}) => {
    const desk: ReaggieDesk = {
      get me() {
        return meNow;
      },
      get ready() {
        return isReady;
      },
      get lastHeard() {
        return lastHeard;
      },
      get lastSilence() {
        return lastSilence;
      },
      roomId: 'spec',
      replica,
      send: message => {
        if (!isReady) return;

        if (message instanceof ArrayBuffer) sent.push(new DataView(message));
        else said.push(message);
      },
      say: command => {
        said.push({ type: 'chat', message: command });
      },
      tell: (event, ...what) => void told.push([event, ...what]),
      nextSequence: () => 1,
      tellRules: () => undefined,
      tellState: () => void told.push(['state']),
      adopt: room => replica.adopt(room),
      cover: () => undefined,
      rejoin: () => undefined,
    };

    replica.adopt(roomWith(change));
    family = boardFamily(desk);
  };

  beforeEach(() => {
    jest.useFakeTimers();
    replica = new ReaggieReplica();
    sent = [];
    said = [];
    told = [];
    isReady = true;
    meNow = me;
    lastHeard = Date.now();
    lastSilence = { from: 0, to: 0 };
    open();
  });

  afterEach(() => jest.useRealTimers());

  const opcodes = () => sent.map(view => view.getUint8(0));
  const receive = (frame: ArrayBuffer) => {
    const view = new DataView(frame);

    family.opcodes![view.getUint8(0)](view);
  };
  const tellings = (event: string) => told.filter(([name]) => name === event);
  const placementAt = (group: ReaggieGroup, x: number, y: number): PiecePlacement[] => {
    const before = { x: group.x, y: group.y };

    group.x = x;
    group.y = y;

    const placements = replica.placementsOf(group);

    Object.assign(group, before);

    return placements;
  };

  it('picks, moves and drops a group by its middle on the board of Reaggie', () => {
    const group = replica.group(0)!;
    const [there] = placementAt(group, 1300, 1200);

    family.sends!.grab!('p-0-0');
    family.sends!.move!('p-0-0', there.x, there.y);
    family.sends!.drop!('p-0-0', there.x, there.y);

    expect(opcodes()).toEqual([Opcode.Pick, Opcode.Move, Opcode.Drop]);
    expect(readPlacements(sent[0])).toEqual([{ id: 0, x: 1000, y: 1000 }]);

    const [dropped] = readPlacements(sent[2]);

    expect(dropped.x).toBeCloseTo(1300, 2);
    expect(dropped.y).toBeCloseTo(1200, 2);
    expect(group.dragged).toBeUndefined();
    expect(tellings('onDrops').at(-1)![2]).toBe('r1');
  });

  it('puts down with a piece also the neighbor that was carried along and that the table does not name', () => {
    const [first, second] = [replica.group(0)!, replica.group(1)!];

    Object.assign(second, { x: first.x + 400, y: first.y });
    family.sends!.grab!('p-0-0');
    expect(readPlacements(sent[0]).map(({ id }) => id)).toEqual([0, 1]);

    const [there] = placementAt(first, 1300, 1200);

    family.sends!.drop!('p-0-0', there.x, there.y);
    jest.advanceTimersByTime(1000);

    expect(replica.groups().filter(group => group.dragged === me)).toEqual([]);

    const laid = sent.filter(view => view.getUint8(0) === Opcode.Drop).flatMap(view => readPlacements(view));

    expect(laid.map(({ id, x, y }) => [id, Math.round(x), Math.round(y)])).toEqual([
      [0, 1300, 1200],
      [1, 1700, 1200],
    ]);
  });

  it('gives the place back to what lay against a piece that somebody else carried off', () => {
    const [first, second] = [replica.group(0)!, replica.group(1)!];

    Object.assign(second, { x: first.x + 400, y: first.y });
    receive(encodePlacements(Opcode.Pick, other, [{ id: 0, x: 1000, y: 1000 }]));
    receive(encodePlacements(Opcode.Move, other, [{ id: 0, x: 2000, y: 2000 }]));
    receive(encodePlacements(Opcode.Drop, other, [{ id: 0, x: 2000, y: 2000 }]));

    expect(tellings('onDrops').at(-1)![1]).toEqual([
      ...replica.placementsOf(first),
      ...replica.placementsOf(second),
    ]);
    expect(second).toMatchObject({ x: 1400, y: 1000 });
  });

  it('tells how many pieces laid while away somebody else has selected by now', () => {
    receive(encodeGroupIds(Opcode.Select, other, [0, 1]));
    family.sends!.dropMany!([0, 1, 2].flatMap(id => placementAt(replica.group(id)!, 1300 + id * 900, 1200)));
    expect(readPlacements(sent[0]).map(({ id }) => id)).toEqual([2]);

    jest.advanceTimersByTime(20_000);
    expect(tellings('onPutBack')).toEqual([['onPutBack', 2]]);
  });

  it('does not take for moved by somebody else what was in hand when the line was lost', () => {
    const [there] = placementAt(replica.group(0)!, 1300, 1200);
    const groups = roomWith().groups.map(group => (group.id === 1 ? { ...group, x: 3000 } : group));

    family.sends!.grab!('p-0-0');
    family.sends!.move!('p-0-0', there.x, there.y);
    replica.forgetHolders();
    replica.adopt(roomWith({ groups }), undefined, true);
    family.adopt!(roomWith({ groups }));

    const moved = replica.snapshot(9).pieces!.filter(({ sequence }) => sequence === 9);

    expect(moved.map(({ id }) => id)).toEqual(['p-0-1']);
  });

  describe('a lump of which another player gets a piece', () => {
    const carryBoth = () => {
      const [first, second] = [replica.group(0)!, replica.group(1)!];

      Object.assign(second, { x: first.x + 400, y: first.y });
      family.sends!.grab!('p-0-0');

      const [there] = placementAt(first, 1300, 1200);

      family.sends!.move!('p-0-0', there.x, there.y);
      jest.advanceTimersByTime(100);
      sent.length = 0;

      return there;
    };

    it.each([
      ['picks up', () => encodePlacements(Opcode.Pick, other, [{ id: 0, x: 3000, y: 2000 }])],
      ['selects', () => encodeGroupIds(Opcode.Select, other, [0])],
    ])('puts the rest down where it is when somebody %s the one it was grabbed by', (_, frame) => {
      carryBoth();
      receive(frame());

      expect(opcodes()).toEqual([Opcode.Drop]);
      expect(readPlacements(sent[0])).toEqual([{ id: 1, x: 1700, y: 1200 }]);
      expect(replica.group(1)!.dragged).toBeUndefined();
    });

    it.each([
      ['picks up', () => encodePlacements(Opcode.Pick, other, [{ id: 1, x: 3000, y: 2000 }])],
      ['selects', () => encodeGroupIds(Opcode.Select, other, [1])],
    ])('puts the rest down too when somebody %s a neighbor, as the table lets go of all', (_, frame) => {
      carryBoth();
      receive(frame());

      expect(opcodes()).toEqual([Opcode.Drop]);
      expect(readPlacements(sent[0])).toEqual([{ id: 0, x: 1300, y: 1200 }]);
      expect(replica.group(0)!.dragged).toBeUndefined();
    });

    it('puts the rest down when the room is told anew and somebody has selected a neighbor', () => {
      carryBoth();

      const groups = roomWith().groups.map(group => (group.id === 1 ? { ...group, selected: other } : group));

      replica.adopt(roomWith({ groups }));
      family.resynced!(roomWith({ groups }), true, false);

      expect(readPlacements(sent.find(view => view.getUint8(0) === Opcode.Drop)!)).toEqual([
        { id: 0, x: 1300, y: 1200 },
      ]);
      expect(replica.group(0)).toMatchObject({ x: 1300, y: 1200 });
      expect(replica.group(0)!.dragged).toBeUndefined();
    });
  });

  it('sends a move at most every 12 ms, and the last one always', () => {
    const group = replica.group(0)!;

    family.sends!.grab!('p-0-0');

    for (let step = 1; step <= 5; step++) {
      const [there] = placementAt(group, 1000 + step * 10, 1000);

      family.sends!.move!('p-0-0', there.x, there.y);
    }

    expect(opcodes()).toEqual([Opcode.Pick, Opcode.Move]);

    jest.advanceTimersByTime(11);
    expect(opcodes()).toEqual([Opcode.Pick, Opcode.Move]);

    jest.advanceTimersByTime(1);
    expect(opcodes()).toEqual([Opcode.Pick, Opcode.Move, Opcode.Move]);
    expect(readPlacements(sent[2])[0].x).toBeCloseTo(1050, 2);
  });

  it('works out where a hand is once for every message, however often it moves', () => {
    const group = replica.group(0)!;
    const workedOut = jest.spyOn(replica, 'spotFrom');

    family.sends!.grab!('p-0-0');

    for (let step = 1; step <= 9; step++) family.sends!.moves!(placementAt(group, 1000 + step * 10, 1000));

    expect(workedOut).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(12);

    expect(workedOut).toHaveBeenCalledTimes(2);
    expect(replica.group(0)!.x).toBeCloseTo(1090, 2);
  });

  it('lays what is left of a lump where it was moved last, also between two messages', () => {
    const [left, right] = [replica.group(0)!, replica.group(1)!];

    Object.assign(right, { x: left.x + 400, y: left.y });
    family.sends!.grab!('p-0-0');

    for (const x of [1010, 1030]) family.sends!.moves!(placementAt(left, x, 1000));

    expect(readPlacements(sent[1])).toContainEqual({ id: 0, x: 1010, y: 1000 });

    receive(encodePlacements(Opcode.Pick, other, [{ id: 1, x: 1410, y: 1000 }]));

    expect(opcodes()).toEqual([Opcode.Pick, Opcode.Move, Opcode.Drop]);
    expect(readPlacements(sent[2])).toEqual([{ id: 0, x: 1030, y: 1000 }]);
  });

  it('has a hand where it was moved last before the room comes anew', () => {
    const group = replica.group(0)!;

    family.sends!.grab!('p-0-0');

    for (const x of [1010, 1030]) family.sends!.moves!(placementAt(group, x, 1000));

    expect(replica.group(0)!.x).toBeCloseTo(1010, 2);

    family.settle!();

    expect(replica.group(0)!.x).toBeCloseTo(1030, 2);
    expect(opcodes()).toEqual([Opcode.Pick, Opcode.Move]);

    jest.advanceTimersByTime(12);

    expect(readPlacements(sent[2])[0].x).toBeCloseTo(1030, 2);
  });

  it.each([
    [200, 40],
    [600, 50],
  ])('sends a hand of %i groups every %i ms', (count, every) => {
    const groups = Array.from({ length: count }, (_, index) => ({
      id: index,
      ids: [index],
      indices: [index],
      set: 0,
      x: 100 + (index % 30) * 190,
      y: 100 + Math.floor(index / 30) * 190,
    }));

    open({ sets: [{ ...roomWith().sets[0], cols: 30, rows: 20 }], groups });

    const ids = replica.groups().map(group => replica.pieceIdsOf(group)[0]);
    const carry = (by: number) =>
      family.sends!.moves!(
        replica.groups().flatMap(group => placementAt(group, group.x + by, group.y).slice(0, 1)),
      );

    family.sends!.grabs!(ids);
    carry(1);
    carry(2);
    sent.length = 0;

    jest.advanceTimersByTime(every - 1);
    expect(sent).toEqual([]);

    jest.advanceTimersByTime(1);
    expect(opcodes()).toEqual([Opcode.Move]);
    expect(readPlacements(sent[0])).toHaveLength(count);
  });

  it('merges what a drop leaves lying against the group as cut, after the drop, about the middle of both', () => {
    const [left, right] = [replica.group(0)!, replica.group(1)!];
    const placements = placementAt(left, right.x - 400, right.y);

    family.sends!.grab!('p-0-0');
    family.sends!.moves!(placements);
    family.sends!.dropMany!(placements, undefined, 1);

    expect(opcodes()).toEqual([Opcode.Pick, Opcode.Move, Opcode.Drop, Opcode.Merge]);

    const merge = readMerge(sent[3])!;

    expect([merge.kept, merge.merged]).toEqual([0, 1]);
    expect(merge.x).toBeCloseTo(right.x - 200, 2);
    expect(merge.y).toBeCloseTo(right.y, 2);
    expect(replica.group(0)).toBe(replica.group(1));
    expect(replica.group(0)).toMatchObject({ id: 1, indices: [0, 1] });
  });

  it('names each further join by the id the group has by then', () => {
    const [a, b, c] = [replica.group(1)!, replica.group(0)!, replica.group(2)!];

    Object.assign(b, { x: 2000, y: 2000 });
    Object.assign(c, { x: 2800, y: 2000 });

    family.sends!.grab!('p-0-1');
    family.sends!.moves!(placementAt(a, 2400, 2000));
    family.sends!.dropMany!(placementAt(a, 2400, 2000), undefined, 2);

    const merges = sent.slice(3).map(view => readMerge(view)!);

    expect(merges.map(({ kept, merged }) => [kept, merged])).toEqual([
      [1, 2],
      [2, 0],
    ]);
    expect(merges[1].x).toBeCloseTo(2400, 2);
    expect(replica.group(0)).toMatchObject({ id: 2, x: merges[1].x });

    expect(tellings('onDrops').map(([, , sender, , points]) => [sender, points])).toEqual([['r1', 2]]);

    receive(encodeMerge(other, { kept: 3, merged: 4, x: 100, y: 100 }));

    expect(tellings('onDrops').at(-1)!.slice(2)).toEqual(['r2', 1, 1]);
  });

  describe('a drop that joins more than their server takes in a second', () => {
    const merges = () => opcodes().filter(opcode => opcode === Opcode.Merge).length;
    const dropAmongFourteen = () => {
      open({
        sets: [
          { image: 'a.png', width: 2000, height: 1200, imageWidth: 1000, imageHeight: 600, cols: 5, rows: 3 },
        ],
        groups: Array.from({ length: 15 }, (_, index) => ({
          id: index,
          ids: [index],
          indices: [index],
          set: 0,
          x: 1000 + (index % 5) * 400,
          y: 1000 + Math.floor(index / 5) * 400,
        })),
      });

      const group = replica.group(7)!;
      const spot = placementAt(group, group.x, group.y);

      group.x += 900;
      family.sends!.grab!('p-1-2');
      family.sends!.moves!(spot);
      family.sends!.dropMany!(spot, undefined, 1);
    };

    it('makes the rest of the joins a moment later', () => {
      dropAmongFourteen();

      expect(merges()).toBe(8);

      jest.advanceTimersByTime(500);

      expect(merges()).toBeLessThanOrEqual(12);

      jest.advanceTimersByTime(1000);

      expect(merges()).toBe(14);
      expect(replica.groups()).toHaveLength(1);
      expect(tellings('onDrops').reduce((sum, [, , , , joins]) => sum + (joins as number), 0)).toBe(14);
    });

    it('leaves the rest where another took the piece meanwhile', () => {
      dropAmongFourteen();
      replica.group(7)!.dragged = other;
      jest.advanceTimersByTime(2000);

      expect(merges()).toBe(8);
    });
  });

  it('does not join a group another player has picked out', () => {
    const [left, right] = [replica.group(0)!, replica.group(1)!];

    receive(encodeGroupIds(Opcode.Select, other, [1]));
    family.sends!.grab!('p-0-0');
    family.sends!.moves!(placementAt(left, right.x - 400, right.y));
    family.sends!.dropMany!(placementAt(left, right.x - 400, right.y), undefined, 1);
    jest.advanceTimersByTime(1000);

    expect(opcodes()).toEqual([Opcode.Pick, Opcode.Move, Opcode.Drop]);
  });

  it('takes no group that is locked or in the hands of another', () => {
    receive(encodeGroupIds(Opcode.Lock, other, [0]));
    receive(encodePlacements(Opcode.Pick, other, [{ id: 1, x: 2500, y: 1000 }]));

    family.sends!.grabs!(['p-0-0', 'p-0-1', 'p-0-2']);

    expect(readPlacements(sent[0]).map(({ id }) => id)).toEqual([2]);
  });

  it.each([
    [0, 1],
    [1, 0],
  ])('locks what another joins to a locked group, as their server does without a word', (kept, merged) => {
    receive(encodeGroupIds(Opcode.Lock, other, [1]));
    told.length = 0;
    receive(encodeMerge(other, { kept, merged, x: 1200, y: 1000 }));

    expect(told.map(([event]) => event)).toEqual(['onDrops', 'onLock']);
    expect(tellings('onLock')).toEqual([['onLock', ['p-0-0'], 'server']]);
  });

  it('has the page hold what another carries, led by one piece, until it is dropped', () => {
    receive(encodeMerge(other, { kept: 0, merged: 1, x: 1200, y: 1000 }));
    told.length = 0;
    receive(encodePlacements(Opcode.Pick, other, [{ id: 1, x: 1200, y: 1000 }]));
    receive(encodePlacements(Opcode.Move, other, [{ id: 1, x: 1300, y: 1000 }]));

    expect(tellings('onGrabs')).toEqual([['onGrabs', ['p-0-0'], 'r2']]);
    expect(tellings('onMoves').map(([, placements]) => (placements as unknown[]).length)).toEqual([1, 1]);

    receive(encodePlacements(Opcode.Drop, other, [{ id: 1, x: 1300, y: 1000 }]));

    expect(tellings('onDrops').at(-1)![1]).toHaveLength(2);
    expect(tellings('onGrabs')).toHaveLength(1);
  });

  describe('with a piece in the hand of another', () => {
    const at = (event = 'onMoves') => (tellings(event).at(-1)![1] as PiecePlacement[])[0];
    const names = () => told.map(([name]) => name);

    let end: PiecePlacement;

    beforeEach(() => {
      [end] = placementAt(replica.group(0)!, 1300, 1000);
      receive(encodePlacements(Opcode.Pick, other, [{ id: 0, x: 1000, y: 1000 }]));
      told.length = 0;
      receive(encodePlacements(Opcode.Move, other, [{ id: 0, x: 1300, y: 1000 }]));
    });

    it('tells every place as it comes, for the page to draw the way between them', () => {
      expect(told).toEqual([['onMoves', [end]]]);
      expect(jest.getTimerCount()).toBe(0);
    });

    it('tells where it was dropped as the last of its way, and then the drop', () => {
      const [last] = placementAt(replica.group(0)!, 1340, 1000);

      told.length = 0;
      receive(encodePlacements(Opcode.Drop, other, [{ id: 0, x: 1340, y: 1000 }]));

      expect(names()).toEqual(['onMoves', 'onDrops']);
      expect(at()).toEqual(last);
      expect(at('onDrops')).toMatchObject(last);
    });

    it('puts it down where the room has it before it is locked', () => {
      told.length = 0;
      receive(encodeGroupIds(Opcode.Lock, other, [0]));

      expect(names()).toEqual(['onDrops', 'onLock']);
      expect(at('onDrops')).toMatchObject(end);
    });

    it('leaves it where it is drawn when somebody takes it from that hand', () => {
      family.sends!.steal!('p-0-0');
      told.length = 0;
      receive(encodeGroupIds(Opcode.ForceRelease, me, [0]));

      expect(names()).toEqual(['onSteal']);
    });

    it('puts it down where the room has it when a third player selects it out of that hand', () => {
      told.length = 0;
      receive(encodeGroupIds(Opcode.Select, 3, [0]));

      expect(names()).toEqual(['onSelect', 'onDrops', 'onGrabs']);
      expect(at('onDrops')).toMatchObject(end);
      expect(tellings('onGrabs')).toEqual([['onGrabs', ['p-0-0'], 'r2']]);
    });
  });

  it('puts the neighbor of a dropped piece back where it lies, also in the hand of a third player', () => {
    Object.assign(replica.group(1)!, { x: 1400, y: 1000 });
    receive(encodePlacements(Opcode.Pick, other, [{ id: 0, x: 1000, y: 1000 }]));
    receive(encodePlacements(Opcode.Pick, 3, [{ id: 1, x: 1400, y: 1000 }]));
    told.length = 0;
    receive(encodePlacements(Opcode.Drop, other, [{ id: 0, x: 3000, y: 1000 }]));

    expect(tellings('onDrops').at(-1)![1]).toEqual(
      expect.arrayContaining(replica.placementsOf(replica.group(1)!)),
    );
    expect(tellings('onGrabs')).toEqual([['onGrabs', ['p-0-1'], 'r3']]);
  });

  it('leaves the neighbor of a dropped piece with who selected it, also where both were told at once', () => {
    const row = [0, 1, 2].map(id => Object.assign(replica.group(id)!, { x: 1000 + 400 * id, y: 1000 }));

    receive(encodeGroupIds(Opcode.Select, other, [0]));
    receive(encodeGroupIds(Opcode.Select, 3, [1]));
    family.texts!['position_correction']({ groups: row.slice(0, 2).map(({ id, x, y }) => ({ id, x, y })) });
    receive(encodePlacements(Opcode.Pick, other, [{ id: 0, x: 1000, y: 1000 }]));
    told.length = 0;
    receive(encodePlacements(Opcode.Drop, other, [{ id: 0, x: 3000, y: 1000 }]));

    expect(tellings('onDrops').at(-1)![1]).toEqual(expect.arrayContaining(replica.placementsOf(row[1])));
    expect(tellings('onGrabs')).toContainEqual(['onGrabs', ['p-0-1'], 'r3']);
  });

  it('leaves in its hand what somebody still carries off from a neighbor that is put back', () => {
    const row = [0, 1, 2].map(id => Object.assign(replica.group(id)!, { x: 1000 + 400 * id, y: 1000 }));
    const [left, , right] = row.map(({ id, x, y }) => ({ id, x, y }));

    receive(encodeGroupIds(Opcode.Select, 3, [1]));
    receive(encodePlacements(Opcode.Pick, other, [left, right]));
    told.length = 0;
    receive(encodeGroupIds(Opcode.Select, 4, [2]));

    expect(tellings('onGrabs').slice(0, 2)).toEqual([
      ['onGrabs', ['p-0-1'], 'r3'],
      ['onGrabs', ['p-0-0'], 'r2'],
    ]);
  });

  it('has the page hold what others carry once a new board stands, the room itself telling who', () => {
    open({
      groups: roomWith().groups.map(group => (group.id === 4 ? { ...group, dragged: other } : group)),
    });
    family.stated!();

    expect(tellings('onGrabs')).toEqual([['onGrabs', ['p-1-1'], 'r2']]);
  });

  it('loses a carried group to whoever the server gave it to', () => {
    family.sends!.grab!('p-0-0');
    receive(encodePlacements(Opcode.Pick, other, [{ id: 0, x: 1000, y: 1000 }]));

    expect(tellings('onSteal')).toEqual([['onSteal', 'p-0-0', 'r2', 'r1']]);
    expect(tellings('onGrabs')).toEqual([['onGrabs', ['p-0-0'], 'r2']]);

    family.sends!.move!('p-0-0', 0, 0);
    jest.advanceTimersByTime(100);

    expect(opcodes()).toEqual([Opcode.Pick]);
  });

  it('keeps in hand what it carries through a resync, under the id the group has now', () => {
    family.sends!.grab!('p-0-0');

    const room = roomWith();

    room.groups[0] = { ...room.groups[0], id: 40, ids: [0, 40] };

    expect(replica.adopt(room)).toBe(true);
    family.resynced!(room, true);

    const [there] = placementAt(replica.group(40)!, 1300, 1000);

    family.sends!.move!('p-0-0', there.x, there.y);
    family.sends!.drop!('p-0-0', there.x, there.y);

    expect(opcodes()).toEqual([Opcode.Pick, Opcode.Move, Opcode.Drop]);
    expect(readPlacements(sent[2])[0].id).toBe(40);
    expect(readPlacements(sent[2])[0].x).toBeCloseTo(1300, 2);
  });

  it('loses what it carries when a resync says another has it', () => {
    family.sends!.grab!('p-0-0');

    const room = roomWith();

    room.groups[0] = { ...room.groups[0], selected: other };
    replica.adopt(room);
    family.resynced!(room, true);

    expect(tellings('onSteal')).toEqual([['onSteal', 'p-0-0', 'r2', 'r1']]);

    family.sends!.drop!('p-0-0', 0, 0);

    expect(opcodes()).toEqual([Opcode.Pick]);
  });

  it('turns over what it carries when the room does, and does not turn it back', () => {
    open({ flipping: true });
    family.sends!.grab!('p-0-0');

    const { x, y } = replica.group(0)!;

    receive(encodeFlips(0xffff, [{ id: 0, f: true }]));
    Object.assign(replica.group(0)!, { x, y });

    const [[, moved]] = tellings('onMoves') as [string, PiecePlacement[]][];

    expect(moved).toEqual([expect.objectContaining({ pieceId: 'p-0-0', flipped: true })]);

    const [there] = placementAt(replica.group(0)!, 1200, 1000);

    sent.length = 0;
    family.sends!.dropMany!([there]);

    expect(opcodes()).toEqual([Opcode.Drop]);
  });

  it('takes nobody for the carrier of a piece the server itself moves', () => {
    receive(encodePlacements(Opcode.Move, 0xffff, [{ id: 0, x: 1100, y: 1000 }]));

    expect(tellings('onGrabs')).toEqual([]);

    family.sends!.grab!('p-0-0');

    expect(opcodes()).toEqual([Opcode.Pick]);
  });

  it('has who moves a group hold it, when it was picked up before this player came in', () => {
    open();
    family.opcodes![Opcode.Move](new DataView(encodePlacements(Opcode.Move, 9, [{ id: 0, x: 500, y: 400 }])));
    expect(replica.group(0)?.dragged).toBe(9);

    family.opcodes![Opcode.Move](
      new DataView(encodePlacements(Opcode.Move, 0xffff, [{ id: 1, x: 500, y: 400 }])),
    );
    expect(replica.group(1)?.dragged).toBeUndefined();
  });

  it('lays down what the server puts back for a player who leaves, with nobody holding it', () => {
    const at = (x: number) => [{ id: 0, x, y: 400 }];

    receive(encodePlacements(Opcode.Pick, 2, at(500)));
    receive(encodePlacements(Opcode.Drop, 2, at(700)));
    told.length = 0;
    receive(encodePlacements(Opcode.Move, 2, at(500)));

    expect(replica.group(0)).toMatchObject({ x: 500, y: 400 });
    expect(replica.group(0)?.dragged).toBeUndefined();
    expect(tellings('onGrabs')).toEqual([]);
    expect(tellings('onDrops')).toHaveLength(1);
  });

  it('lays down what the server puts back for a player who leaves, also where somebody else has selected it', () => {
    receive(encodePlacements(Opcode.Pick, 2, [{ id: 0, x: 500, y: 400 }]));
    receive(encodePlacements(Opcode.Drop, 2, [{ id: 0, x: 700, y: 400 }]));
    receive(encodeGroupIds(Opcode.Select, 3, [0]));
    told.length = 0;
    receive(encodePlacements(Opcode.Move, 2, [{ id: 0, x: 500, y: 400 }]));

    expect(tellings('onMoves')).toEqual([]);
    expect(tellings('onDrops')).toHaveLength(1);
    expect(tellings('onGrabs')).toEqual([['onGrabs', ['p-0-0'], 'r3']]);
    expect(replica.group(0)).toMatchObject({ x: 500, y: 400, selected: 3 });
  });

  it('lays down what the server puts back for a player who leaves, also where it is locked by now', () => {
    receive(encodePlacements(Opcode.Pick, 2, [{ id: 0, x: 500, y: 400 }]));
    receive(encodePlacements(Opcode.Drop, 2, [{ id: 0, x: 700, y: 400 }]));
    family.sends!.lock!(['p-0-0']);
    told.length = 0;
    receive(encodePlacements(Opcode.Move, 2, [{ id: 0, x: 500, y: 400 }]));

    expect(tellings('onMoves')).toEqual([]);
    expect(tellings('onDrops')).toHaveLength(1);
    expect(tellings('onGrabs')).toEqual([]);
    expect(replica.group(0)).toMatchObject({ x: 500, y: 400, locked: true });
  });

  describe('after a lost connection', () => {
    const layAt = (x: number, y: number) => {
      const [there] = placementAt(replica.group(0)!, x, y);

      family.sends!.grab!('p-0-0');
      family.sends!.drop!('p-0-0', there.x, there.y);
    };
    const comeBack = (x: number, y: number) => {
      const room = roomWith();

      Object.assign(room.groups[0], { x, y });
      sent.length = 0;
      isReady = false;
      replica.adopt(room, undefined, true);
      family.adopt!(room);
      family.texts!['ready']({});
      isReady = true;
      jest.advanceTimersByTime(1000);
    };

    it('lays again what the server took back with it, or never heard of', () => {
      layAt(1200, 1100);
      layAt(1300, 1200);
      comeBack(1000, 1000);

      expect(opcodes()).toEqual([Opcode.Pick, Opcode.Move, Opcode.Drop]);
      expect(readPlacements(sent[2])[0].x).toBeCloseTo(1300, 2);
      expect(replica.group(0)!.y).toBeCloseTo(1200, 2);
    });

    it('lays again also what somebody else had joined to another where it lay', () => {
      layAt(1300, 1200);
      receive(encodeMerge(other, { kept: 0, merged: 1, x: 1300, y: 1200 }));
      layAt(1800, 1700);
      jest.advanceTimersByTime(1000);

      const room = roomWith();

      room.groups.splice(1, 1);
      Object.assign(room.groups[0], { ...replica.group(0)!, x: 1300, y: 1200 });
      sent.length = 0;
      replica.adopt(room, undefined, true);
      family.adopt!(room);
      family.texts!['ready']({});
      jest.advanceTimersByTime(1000);

      expect(opcodes()).toEqual([Opcode.Pick, Opcode.Move, Opcode.Drop]);
      expect(readPlacements(sent[2])[0].x).toBeCloseTo(1800, 2);
    });

    it('leaves what somebody else laid where this player once picked it up and lost it from the hand', () => {
      receive(encodePlacements(Opcode.Drop, other, [{ id: 0, x: 1000, y: 1000 }]));
      family.sends!.grab!('p-0-0');
      receive(encodeGroupIds(Opcode.Select, other, [0]));
      receive(encodeGroupIds(Opcode.Deselect, other, [0]));
      jest.advanceTimersByTime(5000);
      receive(encodePlacements(Opcode.Move, other, [{ id: 0, x: 1300, y: 1200 }]));
      jest.advanceTimersByTime(10_000);
      layAt(1300, 1200);
      comeBack(1000, 1000);

      expect(opcodes()).toEqual([]);
      expect(replica.group(0)).toMatchObject({ x: 1000, y: 1000 });
    });

    it('lays again what the server knows only the first part of', () => {
      layAt(1200, 1100);
      layAt(1300, 1200);
      comeBack(1200, 1100);

      expect(readPlacements(sent.at(-1)!)[0].x).toBeCloseTo(1300, 2);
    });

    const joinTwo = () => {
      const [left, right] = [replica.group(0)!, replica.group(1)!];
      const placements = placementAt(left, right.x - 400, right.y);

      family.sends!.grab!('p-0-0');
      family.sends!.dropMany!(placements, undefined, 1);
      jest.advanceTimersByTime(1000);
      expect(replica.group(0)!.indices).toHaveLength(2);
    };

    it('joins again what it had joined, also where both went on together since', () => {
      joinTwo();

      const there = placementAt(replica.group(0)!, 1500, 3200);

      family.sends!.grab!('p-0-0');
      family.sends!.dropMany!(there, undefined, 0);
      jest.advanceTimersByTime(1000);
      comeBack(1000, 1000);
      jest.advanceTimersByTime(2000);

      const again = replica.groupAt(0, 0)!;

      expect(again.indices).toHaveLength(2);
      expect(again.x).toBeCloseTo(1500, 1);
      expect(again.y).toBeCloseTo(3200, 1);
    });

    it('joins what lies in its place there and only lost its join', () => {
      joinTwo();
      comeBack(2100, 1000);
      jest.advanceTimersByTime(2000);

      expect(opcodes()).toEqual([Opcode.Merge]);
      expect(replica.groupAt(0, 0)!.indices).toHaveLength(2);
    });

    it('leaves what the room still has where it was laid, and what somebody else has moved since', () => {
      layAt(1300, 1200);
      comeBack(1300, 1200);
      expect(sent).toEqual([]);

      layAt(1400, 1200);
      comeBack(3000, 2000);
      expect(sent).toEqual([]);

      layAt(1300, 1200);
      receive(encodePlacements(Opcode.Pick, other, [{ id: 0, x: 1300, y: 1200 }]));
      receive(encodePlacements(Opcode.Drop, other, [{ id: 0, x: 3000, y: 2000 }]));
      comeBack(3000, 2000);
      expect(sent).toEqual([]);
    });

    it('lays again what the server takes back only after the return, for the number this player had', () => {
      meNow = 7;
      family.texts!['ready']({});
      layAt(1300, 1200);
      meNow = me;
      comeBack(1300, 1200);
      expect(sent).toEqual([]);

      receive(encodePlacements(Opcode.Move, 7, [{ id: 0, x: 1000, y: 1000 }]));
      expect(replica.group(0)!.dragged).toBeUndefined();
      jest.advanceTimersByTime(1000);

      expect(readPlacements(sent.at(-1)!)[0].x).toBeCloseTo(1300, 2);
      expect(replica.group(0)!.x).toBeCloseTo(1300, 2);
    });

    it.each([
      ['its drop', false],
      ['all of it', true],
    ])('lays it again also when %s came in only after the return, before that', (_, isWhole) => {
      meNow = 7;
      family.texts!['ready']({});
      layAt(1300, 1200);
      jest.advanceTimersByTime(20_000);
      meNow = me;
      comeBack(isWhole ? 1000 : 1100, 1000);
      jest.advanceTimersByTime(20_000);
      sent.length = 0;

      if (isWhole) receive(encodePlacements(Opcode.Pick, 7, [{ id: 0, x: 1000, y: 1000 }]));
      receive(encodePlacements(Opcode.Drop, 7, [{ id: 0, x: 1300, y: 1200 }]));
      receive(encodePlacements(Opcode.Move, 7, [{ id: 0, x: 1000, y: 1000 }]));
      jest.advanceTimersByTime(1000);

      expect(readPlacements(sent.at(-1)!)[0].x).toBeCloseTo(1300, 2);
      expect(replica.group(0)!.x).toBeCloseTo(1300, 2);
    });

    it('lays it again also when it had done so before, from where it was taken out of the hand', () => {
      const [via] = placementAt(replica.group(0)!, 1150, 1100);
      const [there] = placementAt(replica.group(0)!, 1300, 1200);
      const refuse = () => family.texts!['position_correction']({ groups: [{ id: 0, x: 1150, y: 1100 }] });

      family.sends!.grab!('p-0-0');
      family.sends!.move!('p-0-0', via.x, via.y);
      jest.advanceTimersByTime(100);
      family.sends!.drop!('p-0-0', there.x, there.y);
      jest.advanceTimersByTime(1000);
      receive(encodeGroupIds(Opcode.Select, other, [0]));
      refuse();
      receive(encodeGroupIds(Opcode.Deselect, other, [0]));
      refuse();
      jest.advanceTimersByTime(3000);
      expect(replica.group(0)!.x).toBeCloseTo(1300, 2);

      comeBack(1000, 1000);
      jest.advanceTimersByTime(3000);

      expect(replica.group(0)!.x).toBeCloseTo(1300, 2);
      expect(readPlacements(sent.at(-1)!)[0].x).toBeCloseTo(1300, 2);
    });

    it('says how many pieces it cannot lay again, as somebody else holds them', () => {
      layAt(1300, 1200);

      const room = roomWith();

      Object.assign(room.groups[0], { x: 1000, y: 1000, selected: 2 });
      sent.length = 0;
      isReady = false;
      replica.adopt(room, undefined, true);
      family.adopt!(room);
      family.texts!['ready']({});
      isReady = true;
      jest.advanceTimersByTime(30_000);

      expect(opcodes()).toEqual([]);
      expect(tellings('onPutBack')).toEqual([['onPutBack', 1]]);
    });

    it('lays again on the spot where somebody else had moved it before, also when only told anew', () => {
      layAt(1200, 1100);
      jest.advanceTimersByTime(1000);

      const room = roomWith();

      Object.assign(room.groups[0], { x: 1700, y: 1600 });
      replica.adopt(room);
      family.resynced!(room, true, false);
      layAt(1300, 1200);
      comeBack(1700, 1600);

      expect(opcodes()).toEqual([Opcode.Pick, Opcode.Move, Opcode.Drop]);
      expect(readPlacements(sent.at(-1)!)[0].x).toBeCloseTo(1300, 2);
    });

    it('lays again what the table lays down on its return where the room has it', () => {
      layAt(1300, 1200);
      jest.advanceTimersByTime(1000);
      sent.length = 0;

      const room = roomWith();

      isReady = false;
      replica.adopt(room, undefined, true);
      family.adopt!(room);
      family.sends!.dropMany!(replica.placementsOf(replica.group(0)!));
      isReady = true;
      family.texts!['ready']({});
      jest.advanceTimersByTime(1000);

      expect(opcodes()).toEqual([Opcode.Pick, Opcode.Move, Opcode.Drop]);
      expect(readPlacements(sent.at(-1)!)[0].x).toBeCloseTo(1300, 2);
    });

    it.each([
      ['near', 1100, 1050],
      ['far', 2300, 1200],
    ])('leaves there what it laid again %s, when the table then lays its hand down', (_, x, y) => {
      layAt(x, y);
      jest.advanceTimersByTime(1000);

      const room = roomWith();

      replica.adopt(room, undefined, true);

      const old = replica.placementsOf(replica.group(0)!);

      family.adopt!(room);
      family.texts!['ready']({});
      jest.advanceTimersByTime(10);
      family.sends!.dropMany!(old);
      jest.advanceTimersByTime(1000);

      expect(readPlacements(sent.at(-1)!)[0].x).toBeCloseTo(x, 2);
      expect(replica.group(0)!.x).toBeCloseTo(x, 2);
    });

    it('is laid back where it was, when the player themself then picks it up and brings it there', () => {
      layAt(1100, 1050);
      jest.advanceTimersByTime(1000);

      const room = roomWith();

      replica.adopt(room, undefined, true);

      const old = replica.placementsOf(replica.group(0)!);

      family.adopt!(room);
      family.texts!['ready']({});
      jest.advanceTimersByTime(500);
      family.sends!.grab!(old[0].pieceId);
      family.adopt!(roomWith());
      family.sends!.dropMany!(old);
      jest.advanceTimersByTime(1000);

      expect(replica.group(0)!.x).toBeCloseTo(room.groups[0].x, 2);
    });

    it('leaves it where somebody else laid it after the last move of this player', () => {
      layAt(1300, 1200);
      receive(encodePlacements(Opcode.Pick, other, [{ id: 0, x: 1300, y: 1200 }]));
      receive(encodePlacements(Opcode.Drop, other, [{ id: 0, x: 1700, y: 1600 }]));
      family.texts!['position_correction']({ groups: [{ id: 0, x: 1700, y: 1600 }] });
      jest.advanceTimersByTime(3000);
      comeBack(1700, 1600);

      expect(opcodes()).toEqual([]);
    });

    describe('that had gone silent first', () => {
      const lostOnes = () => {
        jest.advanceTimersByTime(30_000);

        return tellings('onPutBack');
      };

      it('says once how many pieces lie where somebody else moved them meanwhile', () => {
        jest.advanceTimersByTime(5000);
        layAt(1300, 1200);
        comeBack(3000, 2000);
        comeBack(3000, 2000);

        expect(sent).toEqual([]);
        expect(lostOnes()).toEqual([['onPutBack', 1]]);
      });

      it('says it too of what was laid just after the line went silent', () => {
        jest.advanceTimersByTime(1500);
        layAt(1300, 1200);
        comeBack(3000, 2000);

        expect(lostOnes()).toEqual([['onPutBack', 1]]);
      });

      it('says nothing when every move arrived, or was laid again', () => {
        jest.advanceTimersByTime(5000);
        layAt(1300, 1200);
        comeBack(1300, 1200);
        expect(lostOnes()).toEqual([]);

        layAt(1500, 1300);
        comeBack(1300, 1200);
        expect(opcodes()).toEqual([Opcode.Pick, Opcode.Move, Opcode.Drop]);
        expect(lostOnes()).toEqual([]);
      });

      it('says nothing of what somebody moved after the room had heard of it', () => {
        layAt(1300, 1200);
        jest.advanceTimersByTime(5000);
        lastHeard = Date.now();
        comeBack(3000, 2000);

        expect(lostOnes()).toEqual([]);
      });
    });

    it('lays it again once, and not what is locked by now', () => {
      layAt(1300, 1200);
      comeBack(1000, 1000);
      sent.length = 0;
      family.texts!['ready']({});
      jest.advanceTimersByTime(1000);
      expect(sent).toEqual([]);

      layAt(1500, 1200);

      const room = roomWith();

      room.groups[0].locked = true;
      sent.length = 0;
      replica.adopt(room, undefined, true);
      family.adopt!(room);
      family.texts!['ready']({});
      jest.advanceTimersByTime(1000);
      expect(sent).toEqual([]);
    });
  });

  it("asks the server where a piece lies when another's drop crossed its own", () => {
    const [there] = placementAt(replica.group(0)!, 1300, 1200);

    family.sends!.grab!('p-0-0');
    family.sends!.drop!('p-0-0', there.x, there.y);
    sent.length = 0;
    receive(encodePlacements(Opcode.Drop, other, [{ id: 0, x: 3000, y: 2000 }]));
    expect(opcodes()).toEqual([Opcode.Drop]);

    family.texts!['position_correction']({ groups: [{ id: 0, x: 1300, y: 1200 }] });
    expect(replica.group(0)).toMatchObject({ x: 1300, y: 1200 });

    sent.length = 0;
    jest.advanceTimersByTime(11_000);
    receive(encodePlacements(Opcode.Drop, other, [{ id: 0, x: 3000, y: 2000 }]));
    expect(sent).toEqual([]);
  });

  it('asks it too when what the server puts back for somebody who leaves crossed its own', () => {
    const [there] = placementAt(replica.group(0)!, 1300, 1200);

    receive(encodePlacements(Opcode.Pick, other, [{ id: 0, x: 1000, y: 1000 }]));
    receive(encodePlacements(Opcode.Drop, other, [{ id: 0, x: 3000, y: 2000 }]));
    family.sends!.grab!('p-0-0');
    family.sends!.drop!('p-0-0', there.x, there.y);
    jest.advanceTimersByTime(1000);
    sent.length = 0;
    receive(encodePlacements(Opcode.Move, other, [{ id: 0, x: 1000, y: 1000 }]));
    expect(opcodes()).toEqual([Opcode.Drop]);

    family.texts!['position_correction']({ groups: [{ id: 0, x: 1300, y: 1200 }] });
    expect(replica.group(0)).toMatchObject({ x: 1300, y: 1200 });
  });

  describe('an answer that is older than what this player did last', () => {
    const lay = (x: number, y: number) => {
      const [there] = placementAt(replica.group(0)!, x, y);

      family.sends!.grab!('p-0-0');
      family.sends!.drop!('p-0-0', there.x, there.y);
      jest.advanceTimersByTime(1000);
      sent.length = 0;
    };
    const correct = (x: number, y: number) =>
      family.texts!['position_correction']({ groups: [{ id: 0, x, y }] });
    const tellAnew = (change: Partial<ReaggieRoom> = {}) => {
      const room = roomWith(change);

      replica.adopt(room);
      family.resynced!(room, true, false);
    };

    it('makes it ask once where the piece lies, and believe that', () => {
      lay(1300, 1200);
      correct(3000, 2000);
      expect(opcodes()).toEqual([Opcode.Drop]);

      correct(1300, 1200);
      jest.advanceTimersByTime(1000);
      expect(opcodes()).toEqual([Opcode.Drop]);
      expect(replica.group(0)).toMatchObject({ x: 1300, y: 1200 });
    });

    it('is asked about after the room was told anew, also for what was joined meanwhile', () => {
      const [left, right] = [replica.group(0)!, replica.group(1)!];

      family.sends!.grab!('p-0-0');
      family.sends!.dropMany!(placementAt(left, right.x - 400, right.y), undefined, 1);
      jest.advanceTimersByTime(1000);
      sent.length = 0;
      tellAnew();

      expect(opcodes()).toEqual([Opcode.Drop]);
      expect(readPlacements(sent[0]).map(({ id }) => id)).toEqual([0, 1]);

      tellAnew();
      jest.advanceTimersByTime(3000);
      expect(replica.groupAt(0, 0)!.indices).toHaveLength(2);
    });

    it('is asked about for all that this player had joined, also when somebody took that since', () => {
      const [left, right] = [replica.group(0)!, replica.group(1)!];

      family.sends!.grab!('p-0-0');
      family.sends!.dropMany!(placementAt(left, right.x - 400, right.y), undefined, 1);
      jest.advanceTimersByTime(1000);

      const { id, x, y } = replica.groupAt(0, 0)!;

      receive(encodePlacements(Opcode.Pick, other, [{ id, x, y }]));
      receive(encodePlacements(Opcode.Drop, other, [{ id, x: 3000, y: 2000 }]));
      sent.length = 0;
      tellAnew();

      expect(sent.flatMap(readPlacements).map(({ id }) => id)).toContain(1);
    });

    it('is asked for once more when the server took the question for a drop', () => {
      lay(1300, 1200);
      correct(3000, 2000);
      sent.length = 0;
      jest.advanceTimersByTime(5000);
      expect(opcodes()).toEqual([Opcode.Drop]);

      jest.advanceTimersByTime(60_000);
      expect(opcodes()).toEqual([Opcode.Drop]);
    });

    it('is asked for once more also for what that piece was joined to', () => {
      const [left, right] = [replica.group(0)!, replica.group(1)!];

      family.sends!.grab!('p-0-0');
      family.sends!.dropMany!(placementAt(left, right.x - 400, right.y), undefined, 1);
      jest.advanceTimersByTime(1000);
      tellAnew();
      jest.advanceTimersByTime(1500);
      correct(4000, 3000);
      sent.length = 0;
      jest.advanceTimersByTime(6000);

      expect(sent.flatMap(readPlacements).map(({ id }) => id)).toContain(1);
    });

    it('is asked for once more when only the answer to an earlier drop came in, of more pieces', () => {
      lay(1300, 1200);
      correct(3000, 2000);
      family.texts!['position_correction']({
        groups: [0, 3].map(id => ({ id, x: 3000 - 500 * id, y: 2000 })),
      });
      sent.length = 0;
      jest.advanceTimersByTime(5000);

      expect(sent.flatMap(readPlacements).map(({ id }) => id)).toContain(0);
    });

    it('is not asked for again once it came in', () => {
      lay(1300, 1200);
      correct(3000, 2000);
      correct(1300, 1200);
      sent.length = 0;
      jest.advanceTimersByTime(60_000);

      expect(sent).toEqual([]);
    });

    it('is laid again only a few times, also what it was joined to while somebody has selected the piece itself', () => {
      const [left, right] = [replica.group(0)!, replica.group(1)!];
      const groups = roomWith().groups.map(group => (group.id === 1 ? { ...group, selected: other } : group));

      family.sends!.grabs!(['p-0-1', 'p-0-0']);
      family.sends!.dropMany!(
        [...placementAt(right, 3500, 1200), ...placementAt(left, 3100, 1200)],
        undefined,
        1,
      );
      jest.advanceTimersByTime(1000);
      sent.length = 0;

      for (let i = 0; i < 20; i++) {
        tellAnew({ groups: groups.map(group => ({ ...group })) });
        jest.advanceTimersByTime(300);
        correct(left.x, left.y);
        jest.advanceTimersByTime(300);
      }

      expect(opcodes().filter(opcode => opcode === Opcode.Pick).length).toBeLessThan(6);
    });

    it.each([
      ['somebody has selected', { x: 4000, y: 1000, selected: other }],
      ['came to lie where it was laid', { x: 3900, y: 3000 }],
    ])('is laid again only a few times, also a pair that keeps joining, while the third %s', (_, third) => {
      const lying = roomWith().groups.map(group => (group.id === 1 ? { ...group, x: 1400 } : group));
      const groups = lying.map(group => (group.id === 2 ? { ...group, ...third } : group));

      open({ groups: lying });
      family.sends!.grabs!(['p-0-2', 'p-0-1', 'p-0-0']);
      family.sends!.dropMany!(
        [2, 1, 0].flatMap(id => placementAt(replica.group(id)!, 3100 + 400 * id, 3000)),
        undefined,
        2,
      );
      jest.advanceTimersByTime(1000);
      sent.length = 0;

      for (let i = 0; i < 20; i++) {
        tellAnew({ groups: groups.map(group => ({ ...group })) });
        jest.advanceTimersByTime(300);
        for (const id of [0, 1])
          family.texts!['position_correction']({ groups: [{ id, x: 1000 + 400 * id, y: 1000 }] });
        jest.advanceTimersByTime(700);
      }

      expect(opcodes().filter(opcode => opcode === Opcode.Pick).length).toBeLessThan(8);
    });

    it('is not asked for again either when it came in while this player held the piece', () => {
      lay(1300, 1200);
      correct(3000, 2000);
      family.sends!.grab!('p-0-0');
      correct(1300, 1200);

      const [there] = placementAt(replica.group(0)!, 1500, 1200);

      family.sends!.drop!('p-0-0', there.x, there.y);
      jest.advanceTimersByTime(1000);
      sent.length = 0;
      jest.advanceTimersByTime(60_000);

      expect(sent).toEqual([]);
    });

    it('leaves its pieces where a board for everybody puts them, and still asks where they lie', () => {
      const restore = () => {
        const room = roomWith();

        replica.adopt(room);
        family.resynced!(room, true, true);
      };

      lay(1300, 1200);
      restore();
      expect(opcodes()).toEqual([Opcode.Drop]);

      correct(1000, 1000);
      jest.advanceTimersByTime(20_000);
      expect(opcodes()).toEqual([Opcode.Drop]);
      expect(replica.group(0)).toMatchObject({ x: 1000, y: 1000 });
      expect(tellings('onPutBack')).toEqual([]);
    });

    it('lets a piece that still glides home lie where a board for everybody puts it', () => {
      const [there] = placementAt(replica.group(0)!, 3000, 2000);

      family.sends!.grab!('p-0-0');
      family.sends!.drop!('p-0-0', there.x, there.y);
      expect(opcodes()).toEqual([Opcode.Pick, Opcode.Move]);

      const room = roomWith();

      sent.length = 0;
      replica.adopt(room);
      family.resynced!(room, true, true);
      jest.advanceTimersByTime(1000);
      expect(opcodes()).toEqual([Opcode.Drop]);
      expect(readPlacements(sent[0])[0]).toMatchObject({ x: 1000, y: 1000 });
      expect(replica.group(0)).toMatchObject({ x: 1000, y: 1000 });
      expect(replica.group(0)?.dragged).toBeUndefined();
    });

    it('lays again what the server refused and nobody else has, and says after three times that it is lost', () => {
      lay(1300, 1200);

      for (let times = 0; times < 3; times++) {
        sent.length = 0;
        correct(1000, 1000);
        correct(1000, 1000);
        jest.advanceTimersByTime(1000);
        expect(opcodes()).toEqual([Opcode.Drop, Opcode.Pick, Opcode.Move, Opcode.Drop]);
      }

      sent.length = 0;
      correct(1000, 1000);
      correct(1000, 1000);
      expect(tellings('onPutBack')).toEqual([]);
      jest.advanceTimersByTime(20_000);
      correct(1000, 1000);
      jest.advanceTimersByTime(20_000);

      expect(opcodes()).toEqual([Opcode.Drop]);
      expect(tellings('onPutBack')).toEqual([['onPutBack', 1]]);
      expect(replica.group(0)).toMatchObject({ x: 1000, y: 1000 });
    });

    it('lays again what lay where the line was lost halfway, once the server takes that back', () => {
      const { x, y } = replica.group(0)!;

      lay(1300, 1200);
      family.texts!['ready']({});
      correct(1111, 1111);
      correct(1111, 1111);
      jest.advanceTimersByTime(1000);
      expect(opcodes()).toEqual([Opcode.Drop]);

      sent.length = 0;
      meNow = 7;
      receive(encodePlacements(Opcode.Move, me, [{ id: 0, x, y }]));
      jest.advanceTimersByTime(1000);
      expect(opcodes()).toEqual([Opcode.Pick, Opcode.Move, Opcode.Drop]);
      expect(replica.group(0)!.x).toBeCloseTo(1300, 2);
    });

    it('is asked about when somebody else joins another piece to it meanwhile', () => {
      lay(1300, 1200);
      receive(encodeMerge(other, { kept: 0, merged: 1, x: 1000, y: 1000 }));
      expect(opcodes()).toEqual([Opcode.Drop]);

      correct(1300, 1200);
      expect(replica.group(0)).toMatchObject({ x: 1300, y: 1200, indices: [0, 1] });
    });

    it('is asked about once more when still older news of others comes in after the question', () => {
      lay(1300, 1200);

      for (const x of [2000, 2500]) {
        receive(encodePlacements(Opcode.Pick, other, [{ id: 0, x: x - 100, y: 2000 }]));
        receive(encodePlacements(Opcode.Drop, other, [{ id: 0, x, y: 2000 }]));
      }

      expect(opcodes()).toEqual([Opcode.Drop]);
      jest.advanceTimersByTime(2000);
      expect(opcodes()).toEqual([Opcode.Drop, Opcode.Drop]);

      correct(1300, 1200);
      jest.advanceTimersByTime(5000);
      expect(opcodes()).toEqual([Opcode.Drop, Opcode.Drop]);
      expect(replica.group(0)).toMatchObject({ x: 1300, y: 1200 });
    });

    it('is asked about once more also when the room is told anew after that older news', () => {
      lay(1300, 1200);

      for (const x of [2000, 2500]) receive(encodePlacements(Opcode.Drop, other, [{ id: 0, x, y: 2000 }]));

      tellAnew({ groups: [{ id: 0, ids: [0], indices: [0], set: 0, x: 2500, y: 2000 }] });
      sent.length = 0;
      jest.advanceTimersByTime(2000);
      expect(opcodes()).toEqual([Opcode.Drop]);
      expect(readPlacements(sent[0]).map(({ id }) => id)).toEqual([0]);
    });

    it('is asked about again when the room is told anew after somebody took the piece from this hand', () => {
      family.sends!.grab!('p-0-0');
      receive(encodePlacements(Opcode.Pick, other, [{ id: 0, x: 1000, y: 1000 }]));
      receive(encodePlacements(Opcode.Drop, other, [{ id: 0, x: 2000, y: 2000 }]));
      expect(opcodes()).toEqual([Opcode.Pick, Opcode.Drop]);

      tellAnew({ groups: [{ id: 0, ids: [0], indices: [0], set: 0, x: 2600, y: 2300 }] });
      jest.advanceTimersByTime(2000);
      expect(opcodes()).toEqual([Opcode.Pick, Opcode.Drop, Opcode.Drop]);
    });

    it('is asked about once more after one answer to two questions', () => {
      for (const x of [1300, 1500]) {
        lay(x, 1200);
        receive(encodePlacements(Opcode.Drop, other, [{ id: 0, x: 2000 + x, y: 2000 }]));
        expect(opcodes()).toEqual([Opcode.Drop]);
      }

      sent.length = 0;
      correct(4000, 2500);
      jest.advanceTimersByTime(2000);
      expect(opcodes()).toEqual([Opcode.Drop]);

      correct(3500, 2000);
      jest.advanceTimersByTime(5000);
      expect(opcodes()).toEqual([Opcode.Drop]);
      expect(replica.group(0)).toMatchObject({ x: 3500, y: 2000 });
    });

    it('is asked about again when the server answers the question with the whole room', () => {
      lay(1300, 1200);
      receive(encodePlacements(Opcode.Drop, other, [{ id: 0, x: 3300, y: 2000 }]));
      expect(opcodes()).toEqual([Opcode.Drop]);
      sent.length = 0;

      const room = roomWith({
        groups: roomWith().groups.map(group => (group.id === 0 ? { ...group, x: 3300, y: 2000 } : group)),
      });

      replica.adopt(room);
      family.resynced!(room, true, false);
      jest.advanceTimersByTime(2000);

      expect(opcodes()).toEqual([Opcode.Drop]);
      correct(3500, 2000);
      jest.advanceTimersByTime(5000);
      expect(opcodes()).toEqual([Opcode.Drop]);
    });

    it('is asked about once more after more answers than questions', () => {
      lay(1300, 1200);
      receive(encodePlacements(Opcode.Drop, other, [{ id: 0, x: 3300, y: 2000 }]));
      correct(3300, 2000);
      jest.advanceTimersByTime(300);
      sent.length = 0;

      correct(3300, 2000);
      jest.advanceTimersByTime(2000);
      expect(opcodes()).toEqual([Opcode.Drop]);

      correct(3500, 2000);
      jest.advanceTimersByTime(5000);
      expect(opcodes()).toEqual([Opcode.Drop]);
      expect(replica.group(0)).toMatchObject({ x: 3500, y: 2000 });
    });

    it('is asked about with all that this player had joined when a room comes in that shows it apart', () => {
      const [left, right] = [replica.group(0)!, replica.group(1)!];
      const placements = placementAt(left, right.x - 400, right.y);

      family.sends!.grab!('p-0-0');
      family.sends!.moves!(placements);
      family.sends!.dropMany!(placements, undefined, 1);
      receive(encodePlacements(Opcode.Drop, other, [{ id: replica.groupAt(0, 0)!.id, x: 3300, y: 2000 }]));
      jest.advanceTimersByTime(100);
      correct(3300, 2000);
      sent.length = 0;

      tellAnew();

      expect(opcodes()).toEqual([Opcode.Drop]);
      expect(readPlacements(sent[0]).map(({ id }) => id)).toEqual([0, 1]);
    });

    it('is not laid there again when somebody takes the piece while this player carries it on', () => {
      lay(1300, 1200);
      jest.advanceTimersByTime(3000);
      sent.length = 0;

      for (const [index, x] of [1700, 2100].entries()) {
        const [there] = placementAt(replica.group(0)!, x, 1200);

        if (!index) family.sends!.grab!('p-0-0');
        family.sends!.move!('p-0-0', there.x, there.y);
        jest.advanceTimersByTime(100);
      }

      receive(encodeGroupIds(Opcode.Select, other, [0]));
      receive(encodeGroupIds(Opcode.Deselect, other, [0]));
      sent.length = 0;
      correct(1700, 1200);
      jest.advanceTimersByTime(5000);

      expect(opcodes()).not.toContain(Opcode.Pick);
      expect(replica.group(0)).toMatchObject({ x: 1700, y: 1200 });
    });

    it('is not laid there again when others moved the piece on and this player lost it from the hand since', () => {
      lay(1300, 1200);
      jest.advanceTimersByTime(3000);
      receive(encodeGroupIds(Opcode.Select, 3, [0]));
      receive(encodeGroupIds(Opcode.Deselect, 3, [0]));
      receive(encodePlacements(Opcode.Pick, other, [{ id: 0, x: 1000, y: 1000 }]));
      receive(encodePlacements(Opcode.Drop, other, [{ id: 0, x: 1100, y: 1500 }]));
      receive(encodeGroupIds(Opcode.Select, 4, [0]));
      receive(encodePlacements(Opcode.Pick, 4, [{ id: 0, x: 1100, y: 1500 }]));
      receive(encodePlacements(Opcode.Drop, 4, [{ id: 0, x: 2000, y: 2000 }]));
      jest.advanceTimersByTime(1000);
      correct(2000, 2000);
      receive(encodeGroupIds(Opcode.Deselect, 4, [0]));
      jest.advanceTimersByTime(2000);

      const [there] = placementAt(replica.group(0)!, 1700, 1900);

      family.sends!.grab!('p-0-0');
      family.sends!.move!('p-0-0', there.x, there.y);
      jest.advanceTimersByTime(100);
      receive(encodeGroupIds(Opcode.Select, 3, [0]));
      sent.length = 0;
      correct(2000, 2000);
      receive(encodeGroupIds(Opcode.Deselect, 3, [0]));
      correct(2000, 2000);
      jest.advanceTimersByTime(5000);

      expect(opcodes()).not.toContain(Opcode.Pick);
      expect(replica.group(0)).toMatchObject({ x: 2000, y: 2000 });
    });

    it('is put down when somebody had selected the piece only until the server let this player have it', () => {
      const [there] = placementAt(replica.group(0)!, 1300, 1200);

      family.sends!.grab!('p-0-0');
      family.sends!.move!('p-0-0', there.x, there.y);
      jest.advanceTimersByTime(100);
      sent.length = 0;
      receive(encodeGroupIds(Opcode.Select, other, [0]));
      receive(encodeGroupIds(Opcode.Deselect, other, [0]));
      jest.advanceTimersByTime(2000);

      expect(opcodes()).toContain(Opcode.Drop);
    });

    it('is told as lost when somebody selected the piece while it was carried, and it stays halfway', () => {
      const [there] = placementAt(replica.group(0)!, 1300, 1200);

      family.sends!.grab!('p-0-0');
      family.sends!.move!('p-0-0', there.x, there.y);
      jest.advanceTimersByTime(100);
      family.sends!.drop!('p-0-0', there.x + 20, there.y);
      jest.advanceTimersByTime(1000);
      receive(encodeGroupIds(Opcode.Select, other, [0]));
      correct(1300, 1200);
      correct(1300, 1200);
      jest.advanceTimersByTime(20_000);

      expect(tellings('onPutBack')).toEqual([['onPutBack', 1]]);
    });

    it('is asked about when somebody else had joined it to another piece, which it goes on with', () => {
      lay(1300, 1200);
      receive(encodeMerge(other, { kept: 1, merged: 0, x: 1000, y: 1000 }));
      receive(encodePlacements(Opcode.Pick, other, [{ id: 1, x: 1000, y: 1000 }]));
      receive(encodePlacements(Opcode.Drop, other, [{ id: 1, x: 2000, y: 2000 }]));
      jest.advanceTimersByTime(2000);

      expect(opcodes()).toEqual([Opcode.Drop, Opcode.Drop]);
      expect(sent.flatMap(view => readPlacements(view)).map(({ id }) => id)).toEqual([1, 1]);
    });

    it.each([
      ['p-0-0', 0],
      ['p-0-1', 1],
    ])(
      'is laid again when somebody had selected %s on its way to the piece it was joined to',
      (pieceId, id) => {
        const [group, next] = [replica.group(id)!, replica.group(1 - id)!];
        const [via] = placementAt(group, 2000, 2500);
        const placements = placementAt(group, next.x + (id ? 400 : -400), next.y);
        const refuse = () => family.texts!['position_correction']({ groups: [{ id, x: 2000, y: 2500 }] });

        family.sends!.grab!(pieceId);
        family.sends!.move!(pieceId, via.x, via.y);
        jest.advanceTimersByTime(100);
        family.sends!.dropMany!(placements, undefined, 1);
        jest.advanceTimersByTime(1000);
        expect(replica.groupAt(0, id)!.indices).toHaveLength(2);

        receive(encodeGroupIds(Opcode.Select, other, [id]));
        refuse();
        tellAnew({
          groups: roomWith().groups.map(told =>
            told.id === id ? { ...told, x: 2000, y: 2500, selected: other } : told,
          ),
        });
        refuse();
        receive(encodeGroupIds(Opcode.Deselect, other, [id]));
        sent.length = 0;
        refuse();
        jest.advanceTimersByTime(1000);
        refuse();
        jest.advanceTimersByTime(3000);

        const dropped = sent
          .filter(view => view.getUint8(0) === Opcode.Drop)
          .flatMap(view => readPlacements(view));

        expect(opcodes()).toContain(Opcode.Pick);
        expect(dropped.some(({ x }) => Math.abs(x - (next.x + (id ? 400 : -400))) < 1)).toBe(true);
      },
    );

    it('makes it ask where the piece lies that this player laid and locked', () => {
      lay(1300, 1200);
      family.sends!.lock!(['p-0-0']);
      sent.length = 0;
      receive(encodePlacements(Opcode.Move, other, [{ id: 0, x: 1000, y: 1000 }]));
      expect(opcodes()).toEqual([Opcode.Drop]);

      correct(1300, 1200);
      expect(replica.group(0)).toMatchObject({ x: 1300, y: 1200, locked: true });
      expect(tellings('onDrops').at(-1)![1]).toEqual(replica.placementsOf(replica.group(0)!));
    });

    it('is not taken for the answer about what this player selected, which never comes', () => {
      lay(1300, 1200);
      family.sends!.select!(['p-0-0']);
      sent.length = 0;
      correct(3000, 2000);
      correct(3000, 2000);
      jest.advanceTimersByTime(1000);

      expect(opcodes()).toEqual([Opcode.Drop, Opcode.Drop]);
      expect(replica.group(0)).toMatchObject({ x: 1300, y: 1200 });
      expect(tellings('onDrops').at(-1)![1]).toEqual(replica.placementsOf(replica.group(0)!));
    });

    it('leaves what this player selects turned as others turned it since they laid it', () => {
      open({ rotation: true });
      lay(1300, 1200);
      receive(encodeTurns(other, [{ id: 0, rot: 1 }]));
      family.sends!.select!(['p-0-0']);
      sent.length = 0;
      correct(1300, 1200);

      expect(opcodes()).toEqual([Opcode.Drop]);
      expect(replica.group(0)).toMatchObject({ x: 1300, y: 1200, rot: 1 });
    });

    it('leaves what this player selects where others have moved it since they laid it', () => {
      lay(1300, 1200);
      jest.advanceTimersByTime(3000);

      for (const [user, x] of [
        [other, 1500],
        [3, 2000],
      ]) {
        receive(encodePlacements(Opcode.Pick, user, [{ id: 0, x: 1000, y: 1000 }]));
        receive(encodePlacements(Opcode.Drop, user, [{ id: 0, x, y: 1500 }]));
        jest.advanceTimersByTime(200);
        correct(x, 1500);
      }

      family.sends!.select!(['p-0-0']);
      sent.length = 0;
      jest.advanceTimersByTime(5000);

      expect(sent.flatMap(view => readPlacements(view)).filter(({ y }) => y !== 1500)).toEqual([]);
      expect(replica.group(0)).toMatchObject({ x: 2000, y: 1500 });
    });

    it('keeps what this player has selected where they laid it, whatever older news says', () => {
      lay(1300, 1200);
      family.sends!.select!(['p-0-0']);
      sent.length = 0;

      for (const x of [2000, 2500]) receive(encodePlacements(Opcode.Drop, other, [{ id: 0, x, y: 2000 }]));

      jest.advanceTimersByTime(2000);
      expect(opcodes()).toEqual([Opcode.Drop, Opcode.Drop]);
      for (const view of sent) expect(readPlacements(view)[0].x).toBeCloseTo(1300, 2);
      expect(replica.group(0)!.x).toBeCloseTo(1300, 2);
    });

    it('is told as lost when somebody had just selected the piece and it was joined to another here', () => {
      const [left, right] = [replica.group(0)!, replica.group(1)!];

      family.sends!.grab!('p-0-0');
      family.sends!.dropMany!(placementAt(left, right.x - 400, right.y), undefined, 1);
      jest.advanceTimersByTime(1000);

      const groups = roomWith().groups.map(group => (group.id ? group : { ...group, selected: other }));

      tellAnew({ groups });
      tellAnew({ groups });
      jest.advanceTimersByTime(60_000);
      expect(tellings('onPutBack')).toEqual([['onPutBack', 1]]);
    });

    const joinHere = () => {
      const [left, right] = [replica.group(0)!, replica.group(1)!];

      family.sends!.grab!('p-0-0');
      family.sends!.dropMany!(placementAt(left, right.x - 400, right.y), undefined, 1);
      jest.advanceTimersByTime(1000);
      expect(replica.groupAt(0, 0)!.indices).toHaveLength(2);
      sent.length = 0;
    };

    it('is not in the hand of who picked up only the piece that it was joined to here', () => {
      joinHere();

      const { id, x, y } = replica.groupAt(0, 0)!;

      receive(encodePlacements(Opcode.Pick, other, [{ id, x, y }]));
      tellAnew();

      expect(replica.group(id)!.dragged).toBe(other);
      expect(replica.group(1 - id)!.dragged).toBeUndefined();
    });

    it('is asked about when the piece that it was joined to here is joined to another there', () => {
      const [left, right] = [replica.group(0)!, replica.group(1)!];
      const placements = placementAt(right, left.x + 400, left.y);

      family.sends!.grab!('p-0-1');
      family.sends!.moves!(placements);
      family.sends!.dropMany!(placements, undefined, 1);
      receive(encodePlacements(Opcode.Drop, other, [{ id: replica.groupAt(0, 1)!.id, x: 3300, y: 2000 }]));
      jest.advanceTimersByTime(100);
      correct(3300, 2000);
      sent.length = 0;

      const [first, second, , ...rest] = roomWith().groups;

      tellAnew({ groups: [first, { ...second, id: 2, ids: [1], indices: [1, 2] }, ...rest] });

      expect(sent.flatMap(view => readPlacements(view)).map(({ id }) => id)).toContain(0);
    });

    it('is put down after its glide when a room comes in that shows it apart meanwhile', () => {
      joinHere();

      const { id } = replica.groupAt(0, 0)!;
      const [there] = placementAt(replica.group(id)!, 3000, 3000);

      family.sends!.grab!('p-0-0');
      family.sends!.drop!('p-0-0', there.x, there.y);
      expect(opcodes()).toEqual([Opcode.Pick, Opcode.Move]);

      sent.length = 0;
      tellAnew();
      jest.advanceTimersByTime(1000);

      const dropped = sent
        .filter(view => view.getUint8(0) === Opcode.Drop)
        .flatMap(view => readPlacements(view));

      expect(dropped.find(placement => placement.id === id)!.y).toBeCloseTo(3000, 2);
      expect(replica.group(id)!.dragged).toBeUndefined();
    });

    it('stops joining what the server refuses to join, and does not call it lost', () => {
      const [left, right] = [replica.group(0)!, replica.group(1)!];
      const apart = { x: right.x - 400, y: right.y };

      family.sends!.grab!('p-0-0');
      family.sends!.dropMany!(placementAt(left, apart.x, apart.y), undefined, 1);
      jest.advanceTimersByTime(1000);
      expect(opcodes().filter(opcode => opcode === Opcode.Merge)).toHaveLength(1);

      const groups = roomWith().groups.map(group => (group.id ? group : { ...group, ...apart }));

      for (let times = 0; times < 10; times++) {
        if (times === 9) sent.length = 0;
        tellAnew({ groups });
        tellAnew({ groups });
        jest.advanceTimersByTime(2000);
      }

      expect(opcodes()).not.toContain(Opcode.Merge);
      expect(replica.group(0)).toMatchObject(apart);
      jest.advanceTimersByTime(20_000);
      expect(tellings('onPutBack')).toEqual([]);
    });

    it.each([
      ['carried', false],
      ['laid', true],
    ])('is laid down once somebody who selected the piece as it was %s has left', (_, isLaid) => {
      const [there] = placementAt(replica.group(0)!, 1300, 1200);

      family.sends!.grab!('p-0-0');
      family.sends!.move!('p-0-0', there.x, there.y);
      jest.advanceTimersByTime(isLaid ? 100 : 60_000);
      if (isLaid) family.sends!.drop!('p-0-0', there.x, there.y);
      receive(encodeGroupIds(Opcode.Select, other, [0]));
      correct(1300, 1200);
      jest.advanceTimersByTime(120_000);
      sent.length = 0;
      receive(encodeGroupIds(Opcode.Deselect, other, [0]));
      jest.advanceTimersByTime(4000);

      expect(opcodes()).toEqual([Opcode.Drop]);
      expect(readPlacements(sent[0])).toEqual([{ id: 0, x: 1300, y: 1200 }]);
    });

    it('is laid down after the next one too, who selected it before the server heard of that', () => {
      lay(1300, 1200);
      receive(encodeGroupIds(Opcode.Select, other, [0]));
      jest.advanceTimersByTime(60_000);
      receive(encodeGroupIds(Opcode.Deselect, other, [0]));
      receive(encodeGroupIds(Opcode.Select, 3, [0]));
      correct(1300, 1200);
      jest.advanceTimersByTime(60_000);
      sent.length = 0;
      receive(encodeGroupIds(Opcode.Deselect, 3, [0]));

      expect(opcodes()).toEqual([Opcode.Drop]);
    });

    it('is laid down with all that it was joined to, once somebody who selected that before the join has left', () => {
      const [left, right] = [replica.group(0)!, replica.group(1)!];

      family.sends!.grabs!(['p-0-0', 'p-0-1']);
      family.sends!.dropMany!(
        [...placementAt(left, right.x - 400, right.y), ...replica.placementsOf(right)],
        undefined,
        1,
      );
      jest.advanceTimersByTime(1000);
      expect(replica.groups()).toHaveLength(5);

      const joined = replica.groupAt(0, 0)!;

      receive(encodeGroupIds(Opcode.Select, other, [joined.id]));
      jest.advanceTimersByTime(60_000);

      const groups = roomWith().groups.map(group => (group.id > 1 ? group : { ...group, selected: other }));

      tellAnew({ groups });
      jest.advanceTimersByTime(60_000);
      sent.length = 0;
      receive(encodeGroupIds(Opcode.Deselect, other, [0, 1]));
      jest.advanceTimersByTime(5000);

      const asked = sent
        .filter(view => view.getUint8(0) === Opcode.Drop)
        .flatMap(view => readPlacements(view));

      expect(new Set(asked.map(({ id }) => id))).toEqual(new Set([0, 1]));
    });

    it('puts down what it holds when the table hears that a piece touching it is held', () => {
      Object.assign(replica.group(0)!, { x: 2000, y: 1000 });
      Object.assign(replica.group(1)!, { x: 2400, y: 1000, dragged: other });
      family.sends!.grab!('p-0-0');
      expect(replica.group(0)!.dragged).toBe(me);
      sent.length = 0;
      family.stated!();
      expect(tellings('onGrabs').at(-1)![1]).toContain('p-0-1');
      expect(replica.group(0)!.dragged).toBeUndefined();
      expect(opcodes()).toEqual([Opcode.Drop]);
    });

    it('leaves the hand when somebody else turns out to have selected the piece', () => {
      family.sends!.grab!('p-0-0');

      const [there] = placementAt(replica.group(0)!, 1300, 1200);

      family.sends!.move!('p-0-0', there.x, there.y);
      receive(encodeGroupIds(Opcode.Select, other, [0]));
      expect(tellings('onSteal')).toHaveLength(1);
      expect(tellings('onDrops')).toEqual([['onDrops', [there], 'r2', expect.anything(), 0]]);

      correct(1000, 1000);
      expect(replica.group(0)).toMatchObject({ x: 1000, y: 1000, selected: other });
      expect(replica.group(0)?.dragged).toBeUndefined();
      expect(tellings('onDrops')).toHaveLength(2);
    });

    it('says that a move is lost which the server refused, as somebody else had moved the piece before', () => {
      const [there] = placementAt(replica.group(0)!, 1300, 1200);

      family.sends!.grab!('p-0-0');
      family.sends!.drop!('p-0-0', there.x, there.y);
      jest.advanceTimersByTime(500);
      receive(encodePlacements(Opcode.Pick, other, [{ id: 0, x: 1000, y: 1000 }]));
      receive(encodePlacements(Opcode.Drop, other, [{ id: 0, x: 3000, y: 2000 }]));
      receive(encodeGroupIds(Opcode.Select, other, [0]));
      correct(3000, 2000);
      correct(3000, 2000);
      correct(3000, 2000);
      jest.advanceTimersByTime(60_000);
      expect(tellings('onPutBack')).toEqual([['onPutBack', 1]]);
    });

    it('says nothing when a refusal was of an earlier move, and the last one arrived', () => {
      const [there] = placementAt(replica.group(0)!, 1300, 1200);

      family.sends!.grab!('p-0-0');
      family.sends!.drop!('p-0-0', there.x, there.y);
      jest.advanceTimersByTime(500);
      correct(1000, 1000);
      correct(3000, 2000);
      correct(1300, 1200);
      jest.advanceTimersByTime(60_000);
      expect(tellings('onPutBack')).toEqual([]);
    });

    it('says nothing when somebody else moved the piece on, after the server had taken the move', () => {
      const [there] = placementAt(replica.group(0)!, 1300, 1200);

      family.sends!.grab!('p-0-0');
      family.sends!.drop!('p-0-0', there.x, there.y);
      jest.advanceTimersByTime(500);
      receive(encodePlacements(Opcode.Pick, other, [{ id: 0, x: 1300, y: 1200 }]));
      receive(encodePlacements(Opcode.Drop, other, [{ id: 0, x: 3000, y: 2000 }]));
      correct(3000, 2000);
      jest.advanceTimersByTime(60_000);
      expect(tellings('onPutBack')).toEqual([]);
    });

    describe('when the line flows again after a silence', () => {
      const flowAgain = () => {
        lastSilence = { from: lastHeard, to: Date.now() };
        lastHeard = Date.now();
      };
      const layLate = () => {
        jest.advanceTimersByTime(5000);
        lay(1300, 1200);
        jest.advanceTimersByTime(20_000);
        flowAgain();
        receive(encodePlacements(Opcode.Move, 2, [{ id: 0, x: 2000, y: 1500 }]));
        receive(encodePlacements(Opcode.Drop, 2, [{ id: 0, x: 3000, y: 2000 }]));
      };

      it('asks about all that was done in it, and says once what came too late', () => {
        layLate();
        expect(opcodes()).toEqual([Opcode.Drop]);

        correct(3000, 2000);
        correct(3000, 2000);
        jest.advanceTimersByTime(60_000);
        expect(tellings('onPutBack')).toEqual([['onPutBack', 1]]);
      });

      it('says it too when the room is told anew instead, and long after', () => {
        layLate();
        jest.advanceTimersByTime(15_000);
        tellAnew({
          groups: roomWith().groups.map(group => (group.id ? group : { ...group, x: 3000, y: 2000 })),
        });
        jest.advanceTimersByTime(60_000);
        expect(tellings('onPutBack')).toEqual([['onPutBack', 1]]);
      });

      it('says it too when the first thing heard is that another picks the piece up', () => {
        jest.advanceTimersByTime(5000);
        lay(1300, 1200);
        jest.advanceTimersByTime(20_000);
        flowAgain();
        receive(encodePlacements(Opcode.Pick, 2, [{ id: 0, x: 2000, y: 1500 }]));
        correct(2000, 1500);
        correct(2000, 1500);
        jest.advanceTimersByTime(60_000);
        expect(tellings('onPutBack')).toEqual([['onPutBack', 1]]);
      });

      it('says it too when a board for everybody comes in between', () => {
        jest.advanceTimersByTime(5000);
        lay(1300, 1200);
        jest.advanceTimersByTime(20_000);
        flowAgain();

        const room = roomWith({
          groups: roomWith().groups.map(group => (group.id ? group : { ...group, selected: other })),
        });

        replica.adopt(room);
        family.resynced!(room, true, true);
        correct(1000, 1000);
        jest.advanceTimersByTime(60_000);
        expect(tellings('onPutBack')).toEqual([['onPutBack', 1]]);
      });

      it('says nothing of what did arrive', () => {
        layLate();
        correct(1300, 1200);
        jest.advanceTimersByTime(60_000);
        expect(tellings('onPutBack')).toEqual([]);
      });

      it('says nothing of what is moved by somebody else after it', () => {
        jest.advanceTimersByTime(5000);
        flowAgain();
        jest.advanceTimersByTime(100);
        lay(1300, 1200);
        receive(encodePlacements(Opcode.Drop, 2, [{ id: 0, x: 3000, y: 2000 }]));
        correct(3000, 2000);
        jest.advanceTimersByTime(60_000);
        expect(tellings('onPutBack')).toEqual([]);
      });
    });

    it('does not take a piece for carried that was already put down', () => {
      lay(1300, 1200);

      const groups = roomWith().groups.map(group => (group.id ? group : { ...group, dragged: me }));

      tellAnew({ groups });
      expect(replica.group(0)!.dragged).toBeUndefined();
    });
  });

  it('frees what somebody held once they are gone', () => {
    const users = (...ids: number[]) => family.texts!['users']({ users: ids.map(id => ({ id })) });

    users(me, 2);
    receive(encodePlacements(Opcode.Pick, 2, [{ id: 0, x: 500, y: 400 }]));
    users(me, 2);
    expect(replica.group(0)?.dragged).toBe(2);

    users(me);
    expect(replica.group(0)?.dragged).toBeUndefined();

    family.sends!.grab!('p-0-0');
    expect(opcodes()).toEqual([Opcode.Pick]);
  });

  it('takes no more than two groups in a sticky room, until one of them joins', () => {
    open({ ext: { sticky: true } });
    family.sends!.grab!('p-0-0');
    family.sends!.drop!('p-0-0', 0, 0);
    family.sends!.grab!('p-0-1');
    family.sends!.drop!('p-0-1', 0, 0);
    sent.length = 0;

    family.sends!.grab!('p-0-2');
    family.sends!.select!(['p-0-2']);

    expect(sent).toEqual([]);

    family.opcodes![Opcode.UnsetCommitted](new DataView(new Uint8Array([0x63, 0, 0]).buffer));
    family.sends!.grab!('p-0-2');

    expect(opcodes()).toEqual([Opcode.Pick]);
  });

  it('forgets what it was tied to with the connection, since only the server knows what joined meanwhile', () => {
    open({ ext: { sticky: true } });
    family.opcodes![Opcode.SetCommitted](new DataView(new Uint8Array([0x62, 0, 0, 1, 0]).buffer));
    family.adopt!(roomWith());
    family.opcodes![Opcode.SetCommitted](new DataView(new Uint8Array([0x62, 1, 0]).buffer));
    family.sends!.grab!('p-0-2');

    expect(opcodes()).toEqual([Opcode.Pick]);
  });

  it('is tied to nothing once the server lays an earlier board, but still is after a refused move', () => {
    open({ ext: { sticky: true } });
    family.opcodes![Opcode.SetCommitted](new DataView(new Uint8Array([0x62, 0, 0, 1, 0]).buffer));

    const again = roomWith({ ext: { sticky: true } });

    replica.adopt(again);
    family.resynced!(again, true, false);
    family.sends!.grab!('p-0-2');
    family.sends!.drop!('p-0-2', 0, 0);
    expect(sent).toEqual([]);

    replica.adopt(again);
    family.resynced!(again, true, true);
    family.sends!.grab!('p-0-2');
    expect(opcodes()).toEqual([Opcode.Pick]);
  });

  it('stays in the room when another player joins two groups that are one already', () => {
    receive(encodeMerge(other, { kept: 0, merged: 1, x: 1200, y: 1000 }));
    receive(encodeMerge(other, { kept: 0, merged: 1, x: 1250, y: 1010 }));

    expect(replica.outOfStep).toBe(false);
    expect(replica.group(0)).toMatchObject({ x: 1250, y: 1010 });

    receive(encodeMerge(other, { kept: 0, merged: 99, x: 1200, y: 1000 }));

    expect(replica.outOfStep).toBe(true);
  });

  it('names its selection when the server asks for it', () => {
    family.sends!.select!(['p-0-1']);
    family.texts!['reselect']({ type: 'reselect' });

    expect(said).toEqual([{ type: 'reselect', gids: [replica.groupOf('p-0-1')!.id] }]);
  });

  it('lays the loose pieces back where the room began, for a host who may', () => {
    const [first, second] = replica.groups();

    second.locked = true;
    family.texts!['cleanup_layout']({
      type: 'cleanup_layout',
      initialLayout: replica.groups().map(group => ({ ...group, x: 11, y: 22 })),
    });

    const { groups } = said[0] as { groups: { id: number }[] };

    expect(groups).toContainEqual({ id: first.id, x: 11, y: 22 });
    expect(groups.some(({ id }) => id === second.id)).toBe(false);
  });

  describe('laying the loose pieces back on a table made smaller', () => {
    const layBack = () => {
      const { boardWidth, boardHeight } = replica.room!;

      family.texts!['cleanup_layout']({
        type: 'cleanup_layout',
        initialLayout: replica
          .groups()
          .map((group, at) => ({ ...group, x: at ? 40 : boardWidth + 60.5, y: at ? 30 : boardHeight - 200 })),
      });

      return said.map(({ type, message }) => message ?? type);
    };
    const heldBy = (isHost: string[]) =>
      family.texts!['users']({ type: 'users', users: [{ id: me, isHost }] });

    it('makes it as large as they need first, for a host who may', () => {
      heldBy(['Cleanup', 'ResizeBoard']);

      expect(layBack()).toEqual(['/grow 101 0', 'cleanup_positions']);
    });

    it('leaves its size alone for a host who may not', () => {
      heldBy(['Cleanup']);

      expect(layBack()).toEqual(['cleanup_positions']);
    });
  });

  it('lays thousands of pieces back in several messages, for their server takes no longer ones', () => {
    const places = Array.from({ length: 65_535 }, (_, id) => ({ id, x: 12345.6787109375, y: 98765.4296875 }));

    jest.spyOn(replica, 'tidied').mockReturnValue(places);
    family.texts!['cleanup_layout']({ type: 'cleanup_layout', initialLayout: [] });

    expect(said.flatMap(message => message['groups'] ?? [])).toEqual(places);
    expect(Math.max(...said.map(message => JSON.stringify(message).length))).toBeLessThan(256 * 1024);
  });

  describe('laying down more than ten thousand pieces at once', () => {
    const count = 24_000;
    const spots = Array.from({ length: count }, (_, id) => ({
      id,
      x: 100 + (id % 300) * 70,
      y: 100 + Math.floor(id / 300) * 70,
    }));
    const moved = spots.map(({ id, x, y }) => ({ id, x: x + 17, y: y + 17 }));

    const placementsAt = (places: readonly { id: number; x: number; y: number }[]) =>
      places.flatMap(({ id, x, y }) => placementAt(replica.group(id)!, x, y));
    const sentBy = (opcode: number) =>
      sent.filter(view => view.getUint8(0) === opcode).map(view => readPlacements(view));

    beforeEach(() =>
      open({
        sets: [{ ...roomWith().sets[0], width: 15_000, height: 4000, cols: 300, rows: 80 }],
        groups: spots.map(({ id, x, y }) => ({ id, ids: [id], indices: [id], set: 0, x, y })),
        boardWidth: 25_000,
        boardHeight: 8000,
      }),
    );

    it('goes in parts, and every piece is laid once', () => {
      family.sends!.dropMany!(placementsAt(moved));

      expect(sent).toEqual([]);

      jest.advanceTimersByTime(1000);

      expect(opcodes()).toEqual([1, 2, 3].flatMap(() => [Opcode.Pick, Opcode.Drop]));
      expect(sentBy(Opcode.Drop).map(({ length }) => length)).toEqual([10_000, 10_000, 4000]);
      expect(sentBy(Opcode.Drop).flat()).toEqual(moved);
      expect(tellings('onDrops').flatMap(([, placements]) => placements)).toHaveLength(count);
    });

    it('joins nothing to a piece whose turn is still to come', () => {
      const { x, y } = spots[10_299];
      const places = moved.map(place => (place.id === 9999 ? { id: 9999, x, y: y - 50 } : place));

      family.sends!.dropMany!(placementsAt(places));
      jest.advanceTimersByTime(1000);

      expect(opcodes()).not.toContain(Opcode.Merge);
      expect(replica.group(9999)).toMatchObject({ x, y: y - 50, indices: [9999] });
    });

    it('joins pieces of different parts that end up beside each other', () => {
      const { x, y } = moved[10_299];
      const places = moved.map(place => (place.id === 9999 ? { id: 9999, x, y: y - 50 } : place));

      family.sends!.dropMany!(placementsAt(places));
      jest.advanceTimersByTime(1000);

      expect(replica.groupAt(0, 9999)).toBe(replica.groupAt(0, 10_299));
    });

    it('is finished before the player does something else', () => {
      family.sends!.dropMany!(placementsAt(moved));
      jest.advanceTimersByTime(0);
      family.sends!.select!(['p-0-0']);

      expect(opcodes().at(-1)).toBe(Opcode.Select);
      expect(sentBy(Opcode.Drop).flat()).toEqual(moved);

      family.sends!.dropMany!(placementsAt(spots));
      family.sends!.dropMany!(placementsAt(moved));
      jest.advanceTimersByTime(1000);

      expect(moved.every(({ id, x, y }) => replica.group(id)!.x === x && replica.group(id)!.y === y)).toBe(
        true,
      );
    });

    it('leaves out what is laid elsewhere before its turn has come', () => {
      family.sends!.dropMany!(placementsAt(moved));
      jest.advanceTimersByTime(0);
      sent.length = told.length = 0;

      family.sends!.dropMany!(placementsAt(spots.slice(5000)));
      jest.advanceTimersByTime(1000);

      expect(sentBy(Opcode.Drop).flat()).toEqual(spots.slice(5000, 10_000));
      expect(replica.group(0)).toMatchObject({ x: moved[0].x, y: moved[0].y });
      expect(replica.group(20_000)).toMatchObject({ x: spots[20_000].x, y: spots[20_000].y });
    });

    it('sends the rest at once when the player leaves while the line is open', () => {
      family.sends!.dropMany!(placementsAt(moved));
      family.leaving!();

      expect(sentBy(Opcode.Drop).flat()).toEqual(moved);
    });

    it('joins nothing to a piece still to come, also after the room was sent again', () => {
      const { x, y } = spots[10_299];
      const places = moved.map(place => (place.id === 9999 ? { id: 9999, x, y: y - 50 } : place));

      family.sends!.dropMany!(placementsAt(places));

      const again = {
        ...roomWith(),
        sets: [{ ...roomWith().sets[0], width: 15_000, height: 4000, cols: 300, rows: 80 }],
        groups: spots.map(({ id, x: left, y: top }) => ({
          id,
          ids: [id],
          indices: [id],
          set: 0,
          x: left,
          y: top,
        })),
        boardWidth: 25_000,
        boardHeight: 8000,
      };

      replica.adopt(again);
      family.resynced!(again, true, true);
      jest.advanceTimersByTime(1000);

      expect(opcodes()).not.toContain(Opcode.Merge);
      expect(sentBy(Opcode.Drop).flat()).toHaveLength(count);
    });

    it('ends with the room', () => {
      family.sends!.dropMany!(placementsAt(moved));
      family.left!();
      jest.advanceTimersByTime(1000);

      expect(sent).toEqual([]);
    });

    it('selects them in parts too', () => {
      family.sends!.select!(spots.map(({ id }) => replica.pieceIdsOf(replica.group(id)!)[0]));

      expect(opcodes()).toEqual([Opcode.Select, Opcode.Select, Opcode.Select]);
      expect(sent.flatMap(readGroupIds)).toEqual(spots.map(({ id }) => id));
    });
  });

  it('lets go of what the server itself lays somewhere', () => {
    family.sends!.select!(['p-0-0']);
    receive(encodePlacements(Opcode.Drop, 0xffff, [{ id: 0, x: 500, y: 500 }]));

    expect(replica.group(0)!.selected).toBeUndefined();
    expect(tellings('onDeselect')).toHaveLength(1);
  });

  describe('with pieces another has selected', () => {
    beforeEach(() => {
      receive(encodeGroupIds(Opcode.Select, other, [0, 4]));
      told.length = 0;
    });

    const ended = () => tellings('onDeselect').map(([, pieceIds, sender]) => [pieceIds, sender]);

    it.each([
      ['kept', { kept: 0, merged: 1 }],
      ['taken in', { kept: 1, merged: 0 }],
    ])('ends that selection when a join has the group %s, before the pieces land', (_, joined) => {
      receive(encodeMerge(other, { ...joined, x: 1200, y: 1000 }));

      expect(ended()).toEqual([[expect.arrayContaining(['p-0-0']), 'r2']]);
      expect(told.findIndex(([event]) => event === 'onDeselect')).toBeLessThan(
        told.findIndex(([event]) => event === 'onDrops'),
      );

      receive(encodeMerge(other, { kept: 2, merged: 5, x: 1200, y: 3000 }));
      expect(ended()).toHaveLength(1);
    });

    it('ends it when the group is locked, let go or taken away, once each', () => {
      receive(encodeGroupIds(Opcode.Lock, 3, [0]));
      expect(ended()).toEqual([[['p-0-0'], 'r2']]);

      receive(encodeGroupIds(Opcode.Deselect, other, [4]));
      expect(ended()).toEqual([
        [['p-0-0'], 'r2'],
        [['p-1-1'], 'r2'],
      ]);

      receive(encodeGroupIds(Opcode.Select, other, [2]));
      receive(encodeGroupIds(Opcode.ForceRelease, 3, [2]));
      expect(ended()).toHaveLength(3);
    });

    it('ends it when that player leaves', () => {
      family.texts!['users']({ users: [{ id: me }, { id: other }] });
      expect(ended()).toEqual([]);

      family.texts!['users']({ users: [{ id: me }] });
      expect(ended()).toEqual([
        [['p-0-0'], 'r2'],
        [['p-1-1'], 'r2'],
      ]);
    });

    it('knows those of a room sent anew, and ends them too', () => {
      open({
        groups: roomWith().groups.map(group => (group.id === 3 ? { ...group, selected: other } : group)),
      });
      family.state!(false);
      told.length = 0;
      receive(encodeMerge(other, { kept: 3, merged: 4, x: 1200, y: 2500 }));

      expect(ended()).toEqual([[expect.arrayContaining(['p-1-0']), 'r2']]);
    });
  });

  it('moves what it has selected itself when the server puts it elsewhere', () => {
    family.sends!.select!(['p-0-0']);
    told.length = 0;
    receive(encodePlacements(Opcode.Move, 0xffff, [{ id: 0, x: 1100, y: 1000 }]));

    expect(tellings('onDrops').map(([, placements]) => placements)).toEqual([
      [expect.objectContaining({ pieceId: 'p-0-0' })],
    ]);
    expect(replica.group(0)?.selected).toBe(me);
  });

  it('puts a refused drop back where the server says', () => {
    family.sends!.grab!('p-0-0');
    family.sends!.drop!('p-0-0', -900, -900);
    told.length = 0;
    family.texts!['position_correction']({ groups: [{ id: 0, x: 200, y: 200 }] });

    expect(tellings('onDrops')).toHaveLength(1);
    expect(replica.group(0)).toMatchObject({ x: 200, y: 200 });
  });

  it('picks groups out and lets them go, and leaves out one the server refuses', () => {
    family.sends!.select!(['p-0-0', 'p-0-1']);

    expect(readGroupIds(sent[0])).toEqual([0, 1]);

    receive(encodeGroupIds(Opcode.ForceRelease, me, [1]));

    expect(tellings('onSelect')).toEqual([['onSelect', ['p-0-1'], 'r1']]);

    family.sends!.deselect!(['p-0-0', 'p-0-1']);

    expect(sent[1].getUint8(0)).toBe(Opcode.Deselect);
    expect(readGroupIds(sent[1])).toEqual([0]);
  });

  it('leaves a piece to who selected it first when the server refuses to select it for this player too', () => {
    family.sends!.select!(['p-0-0']);
    receive(encodeGroupIds(Opcode.Select, other, [0]));
    told.length = 0;
    receive(encodeGroupIds(Opcode.ForceRelease, me, [0]));

    expect(told).toEqual([]);
    expect(replica.group(0)!.selected).toBe(other);

    sent.length = 0;
    family.sends!.grab!('p-0-0');
    expect(sent).toEqual([]);
  });

  it('never picks out more than one group at a time where the server bans for it', () => {
    open({ norectselect: true });
    family.sends!.select!(['p-0-0', 'p-0-1', 'p-0-2']);

    expect(sent.map(readGroupIds)).toEqual([[0]]);
    expect(tellings('onSelect')[0][1]).toEqual(['p-0-1', 'p-0-2']);

    sent.length = 0;
    family.texts!['users']({ users: [{ id: me, isHost: ['ChangeRoomSettings'] }] });
    family.sends!.select!(['p-0-1', 'p-0-2']);

    expect(sent.map(readGroupIds)).toEqual([[1, 2]]);
  });

  it('lays down what somebody locks in the hand of this player where it was carried to', () => {
    const [there] = placementAt(replica.group(0)!, 1300, 1200);

    family.sends!.grab!('p-0-0');
    family.sends!.move!('p-0-0', there.x, there.y);
    jest.advanceTimersByTime(100);
    told.length = 0;
    receive(encodeGroupIds(Opcode.Lock, other, [0]));

    expect(told.map(([name]) => name)).toEqual(['onSteal', 'onDrops', 'onLock']);
    expect(tellings('onDrops')[0][1]).toEqual([there]);
    expect(replica.group(0)).toMatchObject({ x: 1300, y: 1200, locked: true });
  });

  it('locks and unlocks whole groups, and takes a lock back where only the host may', () => {
    family.sends!.lock!(['p-0-0']);
    family.sends!.lock!(['p-0-0']);
    family.sends!.unlock!(['p-0-0']);

    expect(opcodes()).toEqual([Opcode.Lock, Opcode.Unlock]);

    open({ nolockunlock: true });
    sent.length = 0;
    family.sends!.lock!(['p-0-0']);

    expect(sent).toEqual([]);
    expect(tellings('onUnlock')).toEqual([['onUnlock', ['p-0-0'], 'server']]);
  });

  it.each([
    ['holds', encodePlacements(Opcode.Pick, other, [{ id: 0, x: 1000, y: 1000 }])],
    ['has selected', encodeGroupIds(Opcode.Select, other, [0])],
  ])('takes a lock back at once on a piece that somebody else %s', (_, taking) => {
    receive(taking);
    told.length = 0;
    family.sends!.lock!(['p-0-0', 'p-0-1']);

    expect(sent.map(readGroupIds)).toEqual([[1]]);
    expect(tellings('onUnlock')).toEqual([['onUnlock', ['p-0-0'], 'server']]);
    expect(replica.group(0)!.locked).toBeFalsy();
  });

  it('takes a lock back that the room refuses, and none that this player took back before', () => {
    family.sends!.lock!(['p-0-0']);
    receive(encodeGroupIds(Opcode.Unlock, me, [0]));

    expect(tellings('onUnlock')).toEqual([['onUnlock', ['p-0-0'], 'server']]);
    expect(replica.group(0)!.locked).toBe(false);

    family.sends!.lock!(['p-0-0']);
    receive(encodeGroupIds(Opcode.Lock, me, [0]));
    family.sends!.unlock!(['p-0-0']);
    receive(encodeGroupIds(Opcode.Unlock, me, [0]));

    expect(tellings('onUnlock').at(-1)).toEqual(['onUnlock', ['p-0-0'], `r${me}`]);
  });

  it('never turns or flips a piece in a room whose pieces do not: the server bans for it', () => {
    const [there] = replica.placementsOf(replica.group(0)!);

    family.sends!.grab!('p-0-0');
    family.sends!.moves!([{ ...there, turn: 1, flipped: true }]);
    family.sends!.dropMany!([{ ...there, turn: 1, flipped: true }]);

    expect(opcodes()).not.toContain(Opcode.Rotate);
    expect(opcodes()).not.toContain(Opcode.Flip);
  });

  describe('a group that is let go far from where it lies', () => {
    const land = () => jest.advanceTimersByTime(400);
    const goTo = (x: number, y = 1000) =>
      family.sends!.dropMany!(placementAt(replica.group(0)!, x, y), undefined, 0);

    it('goes there as a move, which their page glides, and is put down once it is there', () => {
      goTo(3000);

      expect(opcodes()).toEqual([Opcode.Pick, Opcode.Move]);
      expect(readPlacements(sent[0])).toEqual([{ id: 0, x: 1000, y: 1000 }]);
      expect(readPlacements(sent[1])[0].x).toBeCloseTo(3000, 2);
      expect(tellings('onDrops')).toHaveLength(1);

      jest.advanceTimersByTime(399);
      expect(sent).toHaveLength(2);

      jest.advanceTimersByTime(1);
      expect(opcodes()).toEqual([Opcode.Pick, Opcode.Move, Opcode.Drop]);
      expect(readPlacements(sent[2])[0].x).toBeCloseTo(3000, 2);
      expect(replica.group(0)!.dragged).toBeUndefined();
      expect(tellings('onDrops')).toHaveLength(1);
    });

    it('is put down at once where it lies close by, or is one of more than 500', () => {
      goTo(1100);
      expect(opcodes()).toEqual([Opcode.Pick, Opcode.Drop]);

      open({
        sets: [
          { image: 'a.png', width: 9000, height: 800, imageWidth: 600, imageHeight: 400, cols: 501, rows: 1 },
        ],
        groups: Array.from({ length: 501 }, (_, id) => ({
          id,
          ids: [id],
          indices: [id],
          set: 0,
          x: 1000 + (id % 25) * 100,
          y: 1000 + Math.floor(id / 25) * 100,
        })),
      });
      sent.length = 0;
      family.sends!.dropMany!(
        replica.groups().flatMap(group => placementAt(group, group.x + 2500, group.y)),
        undefined,
        0,
      );

      expect(opcodes()).toEqual([Opcode.Pick, Opcode.Drop]);
    });

    it('joins what it touches there only once it has landed', () => {
      const right = replica.group(1)!;

      family.sends!.grab!('p-0-0');
      family.sends!.dropMany!(placementAt(replica.group(0)!, right.x - 400, right.y), undefined, 1);
      expect(opcodes()).toEqual([Opcode.Pick, Opcode.Move]);

      land();
      expect(opcodes()).toEqual([Opcode.Pick, Opcode.Move, Opcode.Drop, Opcode.Merge]);
      expect(replica.group(0)).toBe(replica.group(1));
      expect(tellings('onDrops').reduce((sum, [, , , , joins]) => sum + (joins as number), 0)).toBe(1);
    });

    it('stays in hand when it is picked up on the way', () => {
      goTo(3000);
      family.sends!.grab!('p-0-0');
      land();

      expect(opcodes()).toEqual([Opcode.Pick, Opcode.Move]);
      expect(replica.group(0)!.dragged).toBe(me);

      family.sends!.dropMany!(replica.placementsOf(replica.group(0)!), undefined, 0);
      expect(opcodes().at(-1)).toBe(Opcode.Drop);
    });

    it('is put down first when it is locked or picked out on the way', () => {
      goTo(3000);
      family.sends!.lock!(['p-0-0']);
      land();

      expect(opcodes()).toEqual([Opcode.Pick, Opcode.Move, Opcode.Drop, Opcode.Lock]);
    });

    it('belongs to whoever the server gives it to on the way, without a word about a theft', () => {
      goTo(3000);
      receive(encodePlacements(Opcode.Pick, other, [{ id: 0, x: 3000, y: 1000 }]));
      land();

      expect(opcodes()).toEqual([Opcode.Pick, Opcode.Move]);
      expect(tellings('onSteal')).toEqual([]);
      expect(replica.group(0)!.dragged).toBe(other);
    });

    it('lies where the server says when that is somewhere else', () => {
      goTo(3000);
      told.length = 0;
      family.texts!['position_correction']!({ groups: [{ id: 0, x: 2800, y: 1000 }] });

      expect(opcodes().at(-1)).toBe(Opcode.Drop);
      expect(tellings('onDrops')).toHaveLength(1);
      expect(replica.group(0)).toMatchObject({ x: 2800 });
    });

    it('is put down there also when the server puts it back meanwhile for somebody who leaves', () => {
      goTo(3000);
      receive(encodePlacements(Opcode.Move, other, [{ id: 0, x: 1000, y: 1000 }]));
      land();

      expect(opcodes()).toEqual([Opcode.Pick, Opcode.Move, Opcode.Drop]);
      expect(readPlacements(sent[2])[0].x).toBeCloseTo(3000, 2);
    });

    it('is still put down after the room was told anew', () => {
      goTo(3000);

      const again = roomWith();

      Object.assign(again.groups[0], { x: 3000, dragged: me });
      replica.adopt(again);
      family.resynced!(again, true);
      land();

      expect(opcodes()).toEqual([Opcode.Pick, Opcode.Move, Opcode.Drop]);
      expect(replica.group(0)!.dragged).toBeUndefined();
    });
  });

  it('tells the turning and the flipping of several groups each in one message', () => {
    open({ rotation: true, flipping: true });

    const lying = [0, 1].map(id => replica.placementsOf(replica.group(id)!)[0]);

    family.sends!.dropMany!(lying.map(there => ({ ...there, turn: 1, flipped: false })));

    expect(opcodes()).toEqual([Opcode.Pick, Opcode.Rotate, Opcode.Drop]);
    expect(readTurns(sent[1])).toEqual([
      { id: 0, rot: 1 },
      { id: 1, rot: 1 },
    ]);

    sent.length = 0;
    family.sends!.dropMany!(lying.map(there => ({ ...there, turn: 3, flipped: true })));

    expect(opcodes()).toEqual([Opcode.Pick, Opcode.Flip, Opcode.Drop]);
  });

  it('turns over a block of a puzzle that turns whole, and lays all of it where the server says', () => {
    const [set] = roomWith().sets;

    open({ flipping: true, sets: [{ ...set, linked: true }] });

    const [left, right] = [0, 1].map(id => replica.placementsOf(replica.group(id)!)[0]);
    const mirrored = [
      { ...left, x: right.x, flipped: true },
      { ...right, x: left.x, flipped: true },
    ];

    family.sends!.dropMany!(mirrored);

    expect(opcodes()).toEqual([Opcode.Flip]);
    expect(readFlips(sent[0])).toMatchObject([
      { id: 0, f: true, asOne: true },
      { id: 1, f: true, asOne: true },
    ]);
    expect(replica.group(0)).toMatchObject({ x: 2500, y: 1000, f: true });

    told.length = 0;
    receive(
      encodeFlips(me, [
        { id: 0, f: true, x: 2400, y: 1000 },
        { id: 1, f: true, x: 1100, y: 1000 },
        { id: 2, f: true, x: 4000, y: 1000 },
      ]),
    );

    expect([0, 1, 2].map(id => replica.group(id)?.x)).toEqual([2400, 1100, 4000]);
    expect(replica.group(2)?.f).toBe(true);
    expect((tellings('onDrops')[0][1] as PiecePlacement[]).map(({ pieceId }) => pieceId)).toEqual([
      'p-0-0',
      'p-0-1',
      'p-0-2',
    ]);
  });

  it('says nothing of a block where the pieces of that puzzle turn over in their places', () => {
    const [set] = roomWith().sets;

    open({ flipping: true, sets: [{ ...set, linked: true }] });
    family.sends!.dropMany!(
      [0, 1].map(id => ({ ...replica.placementsOf(replica.group(id)!)[0], flipped: true })),
    );

    expect(readFlips(sent[0]).map(({ asOne }) => asOne)).toEqual([undefined, undefined]);
  });

  it.each([
    ['one of two groups goes far', true, 1, [undefined, undefined]],
    ['two groups go far', true, 2, [true, true]],
    ['the puzzle is not linked', false, 2, [undefined, undefined]],
  ])('asks for a flip as one block only where several go far: %s', (_, linked, far, asked) => {
    const [set] = roomWith().sets;

    open({ flipping: true, sets: [{ ...set, linked }] });
    family.sends!.dropMany!(
      [0, 1].map(id => {
        const there = replica.placementsOf(replica.group(id)!)[0];

        return { ...there, y: there.y + (id < far ? 1000 : 0), flipped: true };
      }),
    );

    const flips = sent.find(view => view.getUint8(0) === Opcode.Flip)!;

    expect(readFlips(flips).map(({ asOne }) => asOne)).toEqual(asked);
  });

  it('shows what somebody turned in the hand of this player once it is laid down', () => {
    open({ rotation: true });

    const [there] = placementAt(replica.group(0)!, 1300, 1200);

    family.sends!.grab!('p-0-0');
    receive(encodeTurns(other, [{ id: 0, rot: 1 }]));
    told.length = 0;
    family.sends!.drop!('p-0-0', there.x, there.y);
    jest.advanceTimersByTime(1000);

    const [, placements, sender] = tellings('onDrops').at(-1)!;

    expect(placements).toEqual([expect.objectContaining({ pieceId: 'p-0-0', turn: 1 })]);
    expect(sender).toBe('r65535');
  });

  it('turns and flips a lying group: picked, faced, dropped', () => {
    open({ rotation: true, flipping: true });

    const [there] = replica.placementsOf(replica.group(0)!);

    family.sends!.dropMany!([{ ...there, turn: 1, flipped: false }]);

    expect(opcodes()).toEqual([Opcode.Pick, Opcode.Rotate, Opcode.Drop]);
    expect(readTurns(sent[1])).toEqual([{ id: 0, rot: 1 }]);

    sent.length = 0;
    family.sends!.dropMany!([{ ...there, turn: 3, flipped: true }]);

    expect(opcodes()).toEqual([Opcode.Pick, Opcode.Flip, Opcode.Drop]);
    expect(replica.group(0)).toMatchObject({ rot: 3, f: true });

    told.length = 0;
    receive(encodeFlips(me, [{ id: 0, f: true }]));

    expect(told).toEqual([]);
    expect(replica.group(0)).toMatchObject({ x: 1000, y: 1000 });
  });

  it('asks about both parts of a join when the room is told anew from before, also with a question open', () => {
    Object.assign(replica.group(0)!, { x: 2000, y: 1000 });
    Object.assign(replica.group(1)!, { x: 2350, y: 1000 });
    family.sends!.grab!('p-0-1');
    family.sends!.dropMany!(placementAt(replica.group(1)!, 2400, 1000), undefined, 1);
    expect(opcodes().at(-1)).toBe(Opcode.Merge);
    receive(encodePlacements(Opcode.Drop, other, [{ id: 0, x: 2100, y: 1100 }]));

    const before = roomWith();

    Object.assign(before.groups[0], { x: 2100, y: 1100 });
    Object.assign(before.groups[1], { x: 2350, y: 1000 });
    sent.length = 0;
    replica.adopt(before);
    family.resynced!(before, true, false);
    jest.advanceTimersByTime(2000);

    const asked = sent
      .filter(view => view.getUint8(0) === Opcode.Drop)
      .flatMap(view => readPlacements(view).map(({ id }) => id));

    expect(asked).toContain(0);
  });

  it.each([0, 1])(
    'keeps both parts of a join in hand when the room is told anew from before it: %i',
    index => {
      Object.assign(replica.group(0)!, { x: 2000, y: 1000 });
      Object.assign(replica.group(1)!, { x: 2350, y: 1000 });
      family.sends!.grab!('p-0-1');
      family.sends!.dropMany!(placementAt(replica.group(1)!, 2400, 1000), undefined, 1);
      expect(replica.group(0)).toBe(replica.group(1));
      family.sends!.grab!(`p-0-${index}`);

      const before = roomWith();

      Object.assign(before.groups[0], { x: 2000, y: 1000 });
      Object.assign(before.groups[1], { x: 2350, y: 1000 });
      replica.adopt(before);
      family.resynced!(before, true, false);

      const [one, other] = [replica.group(0)!, replica.group(1)!];

      expect(one).not.toBe(other);
      expect([one.dragged, other.dragged]).toEqual([me, me]);
      expect(other.x - one.x).toBeCloseTo(400, 2);

      const [there] = placementAt(replica.group(index)!, 3000, 2000);

      sent.length = 0;
      family.sends!.drop!(`p-0-${index}`, there.x, there.y);
      jest.advanceTimersByTime(3000);
      expect(replica.groups().filter(({ dragged }) => dragged === me)).toEqual([]);

      const dropped = sent
        .filter(view => view.getUint8(0) === Opcode.Drop)
        .flatMap(view => readPlacements(view).map(({ id }) => id));

      expect(dropped).toEqual(expect.arrayContaining([0, 1]));
    },
  );

  it('asks about what it joined when the room is told anew from before, also after giving up on laying it', () => {
    const start = { x: 2000, y: 3000 };

    Object.assign(replica.group(0)!, { x: 2000, y: 1000 });
    Object.assign(replica.group(1)!, start);

    const [there] = placementAt(replica.group(1)!, 2400, 1000);
    const correct = (x: number, y: number) =>
      family.texts!['position_correction']({ groups: [{ id: 1, x, y }] });

    family.sends!.grab!('p-0-1');
    jest.advanceTimersByTime(300);
    family.sends!.drop!('p-0-1', there.x, there.y);
    jest.advanceTimersByTime(60);

    for (let refusal = 0; refusal < 3; refusal++) {
      correct(start.x, start.y);
      correct(start.x, start.y);
      jest.advanceTimersByTime(5);
    }

    jest.advanceTimersByTime(400);
    expect(opcodes().at(-1)).toBe(Opcode.Merge);
    expect(replica.group(0)).toBe(replica.group(1));
    correct(2400, 1000);
    sent.length = 0;

    const before = roomWith();

    Object.assign(before.groups[0], { x: 2000, y: 1000 });
    Object.assign(before.groups[1], { x: 2400, y: 1000, dragged: me });
    replica.adopt(before);
    family.resynced!(before, true, false);
    jest.advanceTimersByTime(3000);

    const asked = sent
      .filter(view => view.getUint8(0) === Opcode.Drop)
      .flatMap(view => readPlacements(view).map(({ id }) => id));

    expect(replica.group(0)).not.toBe(replica.group(1));
    expect(asked).toContain(0);
  });

  describe('at the edge of the board', () => {
    const placing: readonly number[] = [Opcode.Pick, Opcode.Move, Opcode.Drop];
    const placesSent = () =>
      sent.filter(view => placing.includes(view.getUint8(0))).flatMap(view => readPlacements(view));

    it('sends no place that their server would put back, nor remembers or shows one', () => {
      const [beyond] = placementAt(replica.group(0)!, 5801.4, 3950);

      family.sends!.grab!('p-0-0');
      family.sends!.move!('p-0-0', beyond.x, beyond.y);
      jest.advanceTimersByTime(1000);
      family.sends!.drop!('p-0-0', beyond.x, beyond.y);

      expect(placesSent().slice(1)).toEqual([
        { id: 0, x: 5800, y: 3800 },
        { id: 0, x: 5800, y: 3800 },
      ]);
      expect(replica.group(0)).toMatchObject({ x: 5800, y: 3800 });
      expect(tellings('onDrops').at(-1)![1]).toEqual(replica.placementsOf(replica.group(0)!));
    });

    it('keeps every group of a lump by its own size', () => {
      const [beyond] = placementAt(replica.group(0)!, 100, 1000);

      family.sends!.grabs!(['p-0-0', 'p-0-1']);
      family.sends!.moves!([
        { ...beyond, pieceId: 'p-0-0' },
        { ...placementAt(replica.group(1)!, 7000, 1000)[0], pieceId: 'p-0-1' },
      ]);
      jest.advanceTimersByTime(1000);

      expect(placesSent().slice(-2)).toEqual([
        { id: 0, x: 200, y: 1000 },
        { id: 1, x: 5800, y: 1000 },
      ]);
    });

    it('picks up what a turn has brought over the edge from where their server lets it be', () => {
      const set = roomWith().sets[0];

      open({ rotation: true, sets: [{ ...set, height: 400 }] });
      Object.assign(replica.group(0)!, { x: 200, y: 100 });
      receive(encodeTurns(other, [{ id: 0, rot: 1 }]));
      family.sends!.grab!('p-0-0');

      expect(placesSent()).toEqual([{ id: 0, x: 200, y: 200 }]);
    });

    it('follows somebody who moves 60,000 pieces at once without standing still', () => {
      const groups = Array.from({ length: 60_000 }, (_, id) => ({
        id,
        ids: [id],
        indices: [id],
        set: 0,
        x: 100 + (id % 300) * 70,
        y: 100 + Math.floor(id / 300) * 70,
      }));
      const set = { ...roomWith().sets[0], width: 15_000, height: 10_000, cols: 300, rows: 200 };

      open({ sets: [set], groups, boardWidth: 25_000, boardHeight: 18_000 });

      const began = performance.now();

      receive(
        encodeGroupIds(
          Opcode.Select,
          other,
          groups.map(({ id }) => id),
        ),
      );
      for (const opcode of [Opcode.Pick, Opcode.Move, Opcode.Drop])
        receive(encodePlacements(opcode, other, groups));

      expect(performance.now() - began).toBeLessThan(4000);
      expect(tellings('onGrabs').at(-1)![1]).toHaveLength(60_000);
    });

    it('joins to a lump that lies within it', () => {
      Object.assign(replica.group(0)!, { x: 5410, y: 1000 });
      family.sends!.grab!('p-0-1');
      family.sends!.dropMany!(placementAt(replica.group(1)!, 5810, 1000), undefined, 1);
      jest.advanceTimersByTime(1000);

      const merge = sent.map(view => view.getUint8(0) === Opcode.Merge && readMerge(view)).find(Boolean);

      expect(merge).toMatchObject({ x: 5600, y: 1000 });
      expect(replica.groupAt(0, 1)).toMatchObject({ x: 5600, y: 1000, indices: [1, 0] });
    });
  });
});
