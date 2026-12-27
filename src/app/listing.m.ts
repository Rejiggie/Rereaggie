import { noRules, RoomSummary } from 'rejiggie-client/shapes/room.s';

export interface ListedReaggieRoom {
  id: string;
  name: string;
  auth?: boolean;
  tags?: string[];
  sets?: number;
  pieces?: number;
  startTime?: number | string | null;
  rotation?: boolean;
  nsfw?: boolean;
  thumbnail?: string;
  hidePreview?: boolean;
  hasVideo?: boolean;
  gay?: boolean;
  players?: number;
  completion?: number;
  hostName?: string;
}

function startOf(time: ListedReaggieRoom['startTime']): string | null {
  const started = time ? new Date(time) : undefined;

  return started && !Number.isNaN(started.getTime()) ? started.toISOString() : null;
}

export function summaryOf(room: ListedReaggieRoom, url: string): RoomSummary {
  const progress = Math.min(1, Math.max(0, room.completion ?? 0));

  return {
    url,
    name: room.name || room.id,
    isMarkedAsNsfw: !!room.nsfw,
    isComplete: progress === 1,
    settings: { ...noRules, pre: !!room.hidePreview, rotation: !!room.rotation },
    playerCount: room.players ?? 0,
    pieceCount: room.pieces ?? 0,
    placedPieceCount: Math.round(progress * (room.pieces ?? 0)),
    progress,
    startedUtc: startOf(room.startTime),
    thumbnail: room.thumbnail || null,
    isLive: (room.players ?? 0) > 0,
    puzzleCount: room.sets ?? 0,
    tags: room.tags ?? [],
    playTags: room.hasVideo ? ['video'] : [],
    creator: room.hostName ? { name: room.hostName, color: '' } : null,
    hasRainbowTitle: !!room.gay,
  };
}

export function busiestFirst(rooms: readonly ListedReaggieRoom[]): ListedReaggieRoom[] {
  return [...rooms].sort(
    (a, b) => (b.players ?? 0) - (a.players ?? 0) || (a.completion ?? 0) - (b.completion ?? 0),
  );
}
