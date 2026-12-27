import { newcomer } from '../../accounts.m';
import { ListedReaggieRoom } from '../../listing.m';

export interface Awards {
  favorite?: string;
  deadweight?: string;
}

export function awardsOf(stats: { jcfav?: unknown; deadweight?: unknown }): Awards {
  return {
    ...(typeof stats.jcfav === 'string' && stats.jcfav ? { favorite: stats.jcfav } : {}),
    ...(typeof stats.deadweight === 'string' && stats.deadweight ? { deadweight: stats.deadweight } : {}),
  };
}

export function roomOfHost(
  rooms: readonly ListedReaggieRoom[],
  host: string,
  roomId: string,
): ListedReaggieRoom | undefined {
  return host && host !== newcomer.name
    ? rooms.find(room => room.hostName === host && room.id !== roomId)
    : undefined;
}
