import { Timeline } from 'rejiggie-client/history/timeline.m';
import {
  Opcode,
  encodeFlips,
  encodeGroupIds,
  encodeMerge,
  encodePlacements,
  encodeTurns,
} from '../../../app/transport/codec.m';
import { ReaggieRoom } from '../../../app/transport/frames.s';
import { ReplayRecord } from '../../../app/room/replay/replay-file.m';
import { encodeRevert } from '../../../app/room/past.m';
import { groupsAt, historyOf, withBoards } from '../../../app/room/replay/replay-history.m';

const startedAt = Date.UTC(2026, 11, 24, 12);
const set = { image: 'a.png', width: 1200, height: 800, imageWidth: 600, imageHeight: 400, cols: 3, rows: 2 };

const room: ReaggieRoom = {
  name: 'spec',
  seed: 7,
  boardWidth: 6000,
  boardHeight: 4000,
  jitter: '0.1',
  tabSize: '0.1',
  cornerJitter: '0.1',
  sets: [set],
  groups: Array.from({ length: 6 }, (_, index) => ({
    id: index,
    ids: [index],
    indices: [index],
    set: 0,
    x: 1000 + (index % 3) * 1500,
    y: 1000 + Math.floor(index / 3) * 1500,
  })),
};

const begun: ReplayRecord = { at: 0, message: JSON.stringify({ type: 'room', room }) };
const drop = (at: number, user: number, id: number, x: number, y: number): ReplayRecord => ({
  at,
  message: encodePlacements(Opcode.Drop, user, [{ id, x, y }]),
});

const historyFrom = (...records: ReplayRecord[]) => historyOf(records, startedAt)!;

describe('historyOf', () => {
  it('begins with the deal, every piece in one step', () => {
    const history = historyFrom(begun);

    expect(history.chapters).toHaveLength(1);
    expect(history.events).toHaveLength(6);
    expect(new Set(history.events.map(([, batch, , type]) => `${batch} ${type}`))).toEqual(
      new Set(['1 Deal']),
    );
  });

  it('has a step for each drop, by whom and when', () => {
    const history = historyFrom(begun, drop(30, 4, 0, 3000, 3500), drop(42, 5, 1, 500, 500));
    const { stops } = new Timeline(history);

    expect(stops).toHaveLength(3);
    expect(stops.map(({ atUnixMs }) => (atUnixMs - startedAt) / 1000)).toEqual([0, 30, 42]);
    expect(new Set(stops.map(({ player }) => player)).size).toBe(3);
  });

  it('leaves out a drop where the piece already lay', () => {
    expect(new Timeline(historyFrom(begun, drop(3, 4, 0, 1000, 1000))).stops).toHaveLength(1);
  });

  it('moves a joined pair as one', () => {
    const history = historyFrom(
      begun,
      { at: 5, message: encodeMerge(4, { kept: 0, merged: 1, x: 1200, y: 1000 }) },
      drop(9, 4, 0, 3000, 3000),
    );

    expect(history.events.filter(([, batch]) => batch === history.events.at(-1)![1])).toHaveLength(2);
  });

  it('turns and flips pieces', () => {
    const turned = historyFrom(begun, { at: 5, message: encodeTurns(4, [{ id: 2, rot: 1 }]) }).events.at(-1)!;
    const flipped = historyFrom(begun, { at: 5, message: encodeFlips(4, [{ id: 2, f: true }]) }).events.at(
      -1,
    )!;

    expect(turned[8]).toBe(1);
    expect(flipped[9]).toBe(true);
  });

  it('begins a chapter with a puzzle added on the way', () => {
    const added = JSON.stringify({
      new_board: [6000, 8000],
      set,
      groups: room.groups.map(group => ({
        ...group,
        id: group.id + 6,
        ids: [group.id + 6],
        set: 1,
        y: group.y + 4000,
      })),
    });
    const body = new TextEncoder().encode(added);
    const message = new Uint8Array(body.length + 1);

    message[0] = Opcode.NewSet;
    message.set(body, 1);

    const history = historyFrom(begun, { at: 60, message: message.buffer });

    expect(history.chapters.map(({ puzzles }) => puzzles.length)).toEqual([1, 2]);
    expect(history.events).toHaveLength(6 + 12);
  });

  it('has none without a room', () => {
    expect(historyOf([drop(1, 4, 0, 0, 0)], startedAt)).toBeUndefined();
  });
});

describe('going back', () => {
  const join: ReplayRecord = {
    at: 40,
    message: encodeMerge(4, { kept: 0, merged: 1, x: 3000, y: 3500 }),
  };
  const lock: ReplayRecord = { at: 50, message: encodeGroupIds(Opcode.Lock, 4, [2]) };

  it('knows what was joined and locked at an event', () => {
    const records = [begun, drop(30, 4, 0, 3000, 3500), join, lock, drop(60, 5, 3, 500, 500)];
    const { stops } = new Timeline(historyFrom(...records));
    const sizes = stops.map(({ sequence }) => groupsAt(records, sequence).length);

    expect(sizes).toEqual([6, 6, 5, 5]);
    expect(groupsAt(records, stops[2].sequence).some(({ locked }) => locked)).toBe(false);
    expect(groupsAt(records, stops[3].sequence).filter(({ locked }) => locked)).toMatchObject([{ id: 2 }]);
  });

  it('follows the boards this page saw where the file is silent', () => {
    const moved = room.groups.map(group => (group.id === 4 ? { ...group, x: 777 } : group));
    const board = { at: startedAt + 45_000, message: encodeRevert(moved, false) };
    const records = withBoards([begun, drop(30, 4, 0, 3000, 3500), join], [board], startedAt);
    const { stops } = new Timeline(historyOf(records, startedAt)!);

    expect(records.map(({ at }) => at)).toEqual([0, 30, 40, 45]);
    expect(groupsAt(records, stops.at(-1)!.sequence)).toHaveLength(6);
    expect(groupsAt(records, stops.at(-1)!.sequence).find(({ id }) => id === 4)?.x).toBe(777);
  });

  it('begins with the first board this page saw while the room has no file yet', () => {
    const seen = (at: number, x: number) => ({
      at: startedAt + at,
      message: encodeRevert(
        room.groups.map(group => (group.id === 4 ? { ...group, x } : group)),
        false,
      ),
    });
    const records = withBoards(undefined, [seen(5000, 700), seen(9000, 900)], startedAt);
    const history = historyOf(records, startedAt, undefined, room);

    expect(history?.chapters).toHaveLength(1);
    expect(
      groupsAt(records, new Timeline(history!).stops[0].sequence, room).find(({ id }) => id === 4)?.x,
    ).toBe(700);
  });

  it('begins a chapter for a board with a puzzle the file does not know', () => {
    const groups = [...room.groups, { ...room.groups[0], id: 6, ids: [], set: 1, y: 5000 }];
    const live = { ...room, boardHeight: 8000, sets: [set, set], groups };
    const seen = { at: 9, message: encodeRevert(groups, false) };

    expect(historyOf([begun, seen], startedAt, undefined, live)?.chapters).toHaveLength(2);
    expect(historyOf([begun, seen], startedAt)?.chapters).toHaveLength(1);
  });
});
