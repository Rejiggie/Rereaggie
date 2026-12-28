import { ConnectionService } from 'rejiggie-client/tabletop/transport/connection.svc';
import { pauseBefore } from 'rejiggie-client/tabletop/transport/retry.m';
import { ReaggieHubService } from '../transport/transport-reaggie.svc';

export async function enterRoom(
  room: ConnectionService,
  hub: ReaggieHubService,
  roomId: string,
  left: AbortSignal,
  unanswered: (tries: number) => void,
) {
  for (let tries = 1; !left.aborted; tries++) {
    await room.connect(roomId, ['outside']);

    if (left.aborted || room.banned() || room.deleted() || !mayPass(hub)) return;

    unanswered(tries);
    await pause(pauseBefore(tries - 1, Math.random()), left);
  }
}

function mayPass(hub: ReaggieHubService): boolean {
  const refusal = hub.refusal();

  return refusal === 'silent' || refusal === 'unreachable' || (refusal === 'closed' && !hub.said());
}

function pause(milliseconds: number, left: AbortSignal): Promise<void> {
  return new Promise(resolve => {
    const end = () => {
      clearTimeout(timer);
      left.removeEventListener('abort', end);
      resolve();
    };
    const timer = setTimeout(end, milliseconds);

    left.addEventListener('abort', end);
  });
}
