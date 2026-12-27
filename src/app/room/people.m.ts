import { RoomMember } from 'rejiggie-client/shapes/hub.s';
import { ReaggieUser } from '../transport/frames.s';
import { playerIdOf } from '../transport/replica.m';
import { isHost, rightsOf, roomRightsOf } from '../rights.m';

export function memberOf(
  user: ReaggieUser,
  pictureAt: (file: string) => string | undefined = () => undefined,
): RoomMember {
  const rights = rightsOf(user.isHost);
  const avatar = user.avatar && pictureAt(user.avatar);
  const banner = user.banner && pictureAt(user.banner);

  return {
    id: playerIdOf(user.id),
    transport: 'outside',
    name: user.name,
    color: user.color,
    host: isHost(rights),
    rights: roomRightsOf(rights),
    jukeboxBlocked: false,
    areasBlocked: false,
    ...(user.hasToken ? { hasAccount: true } : {}),
    ...(avatar ? { avatar } : {}),
    ...(banner ? { banner } : {}),
  };
}
