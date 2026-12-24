import { ReaggieGroup, ReaggieRoom } from '../../transport/frames.s';

const lifetime = 5 * 60_000;
const fadeTime = 4 * 60_000;

export function rots(room?: Pick<ReaggieRoom, 'ext'> & { endTime?: number }): boolean {
  return !!room?.ext?.rotting && !room.endTime;
}

export function leftOfGroup(
  { rotp, indices }: Pick<ReaggieGroup, 'rotp' | 'indices'>,
  isSticky: boolean,
  now: number,
): number {
  if (!rotp || (!isSticky && indices.length === 1)) return 1;

  return Math.min(1, Math.max(0, (rotp + lifetime - now) / fadeTime));
}
