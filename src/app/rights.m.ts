import { RoomRight } from 'rejiggie-client/shapes/room.s';

export const reaggieRights = [
  'ChangeRoomSettings',
  'KickImmune',
  'Kick',
  'Lock',
  'Restart',
  'Delete',
  'SlowMode',
  'Cleanup',
  'Playlist',
  'Poll',
  'Rollback',
  'Delegate',
  'Notes',
  'ManageChat',
  'ResizeBoard',
] as const;

export type ReaggieRight = (typeof reaggieRights)[number];

const counterparts: Partial<Record<ReaggieRight, RoomRight>> = {
  ChangeRoomSettings: 'settings',
  KickImmune: 'unkickable',
  Kick: 'kick',
  Playlist: 'jukeboxManage',
  Rollback: 'restore',
  ManageChat: 'deleteMessages',
};

const legacyRights = reaggieRights.slice(0, 12);

export function rightsOf(raw: unknown): ReadonlySet<ReaggieRight> {
  if (typeof raw === 'number') return new Set(legacyRights.filter((_, bit) => raw & (1 << bit)));

  if (!Array.isArray(raw)) return new Set();

  if (raw.includes('RoomCreator') || raw.includes('Admin')) return new Set(reaggieRights);

  return new Set(reaggieRights.filter(right => raw.includes(right)));
}

export function isHost(rights: ReadonlySet<ReaggieRight>): boolean {
  return rights.has('Delegate') && rights.has('ChangeRoomSettings');
}

export function roomRightsOf(rights: ReadonlySet<ReaggieRight>): RoomRight[] {
  return [...rights].flatMap(right => counterparts[right] ?? []);
}
