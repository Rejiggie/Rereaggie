import { PiecePlacement } from 'rejiggie-client/shapes/hub.s';
import { HistoryEvent, RoomChapter, RoomHistory } from 'rejiggie-client/shapes/room.s';
import {
  Opcode,
  readFlips,
  readGroupIds,
  readGroups,
  readMerge,
  readMessage,
  readPlacements,
  readTurns,
  senderOf,
} from '../../transport/codec.m';
import { ReaggieGroup, ReaggieMessage, ReaggieRoom, ReaggieSet } from '../../transport/frames.s';
import { ReaggieReplica, isHidden, playerIdOf } from '../../transport/replica.m';
import { PastBoard } from '../past.m';
import { ReplayRecord } from './replay-file.m';

const still = 0.5;

type PictureAt = (image: string) => string | undefined;

export function historyOf(
  records: readonly ReplayRecord[],
  startedAt: number,
  pictureAt?: PictureAt,
  live?: ReaggieRoom,
): RoomHistory | undefined {
  return follow(records, startedAt, pictureAt, live).history;
}

export function groupsAt(
  records: readonly ReplayRecord[],
  sequence: number,
  live?: ReaggieRoom,
): ReaggieGroup[] {
  return follow(records, 0, undefined, live, sequence).groups;
}

function follow(
  records: readonly ReplayRecord[],
  startedAt: number,
  pictureAt?: PictureAt,
  live?: ReaggieRoom,
  until = Infinity,
): { history?: RoomHistory; groups: ReaggieGroup[] } {
  const replica = new ReaggieReplica();
  const chapters: RoomChapter[] = [];
  const events: HistoryEvent[] = [];
  const players = new Map<string, number>();
  const lying = new Map<string, PiecePlacement>();
  let batch = 0;

  const lay = (type: HistoryEvent[3], groups: readonly ReaggieGroup[], user: number, at: number) => {
    const player = playerIdOf(user);
    const moved = groups
      .filter(group => !isHidden(group))
      .flatMap(group => replica.placementsOf(group))
      .filter(placement => !liesAt(placement, lying.get(placement.pieceId)));

    if (!moved.length) return;
    if (!players.has(player)) players.set(player, players.size);

    batch++;

    for (const placement of moved) {
      const { pieceId, x, y, turn, flipped } = placement;

      lying.set(pieceId, placement);
      events.push([
        events.length + 1,
        batch,
        players.get(player) ?? 0,
        type,
        pieceId,
        x,
        y,
        startedAt + at * 1000,
        ...((turn || flipped ? [turn ?? 0, !!flipped] : []) as [number?, boolean?]),
      ]);
    }
  };

  const begin = (room: ReaggieRoom, at: number) => {
    replica.adopt(room, pictureAt);
    chapters.push({
      chapter: chapters.length + 1,
      puzzles: [...replica.puzzles],
      scatterMode: 'grid',
      seed: room.seed,
      startSequence: events.length + 1,
      startedAtUtc: new Date(startedAt + at * 1000).toISOString(),
    });
    lying.clear();
    lay('Deal', replica.groups(), server, at);
  };

  for (const { at, message } of records) {
    if (events.length >= until) break;

    const read = readMessage(message);

    if (read.text) {
      if (read.type === 'room' && !replica.room) begin(read.text['room'] as ReaggieRoom, at);
      else if (read.type === 'push_groups') {
        const groups = (read.text['groups'] as ReaggieGroup[] | undefined) ?? [];

        replica.upsert(groups);
        lay('Drop', groups.map(({ id }) => replica.group(id)).filter(isThere), server, at);
      } else if (
        read.type === 'update' &&
        replica.update((read.text['room'] as Partial<ReaggieRoom> | undefined) ?? {})
      )
        lay('Drop', replica.groups(), server, at);

      continue;
    }

    if (!read.view) continue;

    if (!replica.room) {
      if (read.opcode === Opcode.Revert && live)
        begin({ ...live, groups: readGroups(read.view, 1, !!live.ext?.rotting) }, at);

      continue;
    }

    if (read.opcode === Opcode.Revert) {
      const groups = readGroups(read.view, 1, !!replica.room.ext?.rotting);

      if (groups.every(({ set }) => set < (replica.room?.sets.length ?? 0))) {
        replica.adopt({ ...replica.room, groups }, pictureAt);
        lay('Drop', replica.groups(), server, at);
      } else if (live) begin({ ...live, groups }, at);

      continue;
    }

    if (read.opcode === Opcode.NewSet) {
      const { new_board, set, groups } = JSON.parse(
        new TextDecoder().decode(new Uint8Array(read.view.buffer, read.view.byteOffset + 1)),
      ) as { new_board: [number, number]; set: ReaggieSet; groups: ReaggieGroup[] };

      begin(
        {
          ...replica.room,
          boardWidth: new_board[0],
          boardHeight: new_board[1],
          sets: [...replica.room.sets, set],
          groups: [...replica.groups(), ...groups],
        },
        at,
      );
      continue;
    }

    lay('Drop', laidBy(replica, read), senderOf(read.view), at);
  }

  const groups = replica.groups();

  if (!chapters.length || replica.problem) return { groups };

  return { history: { sequence: events.length, chapters, players: [...players.keys()], events }, groups };
}

/** The server writes its file late and leaves boards that were put back out of it: what this page saw fills that in. */
export function withBoards(
  records: readonly ReplayRecord[] = [],
  boards: readonly PastBoard[],
  startedAt: number,
): ReplayRecord[] {
  const seen = boards.map(({ at, message }) => ({ at: Math.max(0, at - startedAt) / 1000, message }));

  return [...records, ...seen].sort((one, other) => one.at - other.at);
}

const server = 0xffff;

function laidBy(replica: ReaggieReplica, { opcode, view }: ReaggieMessage): ReaggieGroup[] {
  if (!view) return [];

  switch (opcode) {
    case Opcode.Drop:
      return replica.move(readPlacements(view));
    case Opcode.Rotate:
      return replica.turn(readTurns(view));
    case Opcode.Flip:
      return replica.flip(readFlips(view));
    case Opcode.Merge: {
      const merge = readMerge(view);

      if (merge) replica.merge(merge.kept, merge.merged, merge.x, merge.y);

      return [merge && replica.group(merge.kept)].filter(isThere);
    }
    case Opcode.Lock:
    case Opcode.Unlock:
      for (const group of replica.named(readGroupIds(view))) group.locked = opcode === Opcode.Lock;

      return [];
    default:
      return [];
  }
}

function isThere<T>(value: T | undefined): value is T {
  return value !== undefined;
}

function liesAt(now: PiecePlacement, before: PiecePlacement | undefined): boolean {
  return (
    !!before &&
    Math.abs(now.x - before.x) < still &&
    Math.abs(now.y - before.y) < still &&
    (now.turn ?? 0) === (before.turn ?? 0) &&
    !!now.flipped === !!before.flipped
  );
}
