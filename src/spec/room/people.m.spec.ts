import { moderationOf } from 'rejiggie-client/player/roster/member.m';
import { memberOf } from '../../app/room/people.m';

describe('what the player menu offers about a player of these rooms', () => {
  const player = memberOf({ id: 3, name: 'Juno', color: '#112233', isHost: [] });
  const viewer = { playerId: 'me', host: false, rights: [], siteOwner: true };

  it("leaves out what the site owner asks of Rejiggie's own server", () => {
    expect(Object.values(moderationOf(viewer, player))).not.toContain(true);
  });

  it("keeps what goes to the room's own server", () => {
    const offered = moderationOf({ ...viewer, rights: ['kick'], mayVoteKick: true }, player);

    expect(offered).toMatchObject({ kick: true, voteKick: true, barMaker: false });
  });
});
