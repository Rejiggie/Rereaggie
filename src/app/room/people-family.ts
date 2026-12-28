import { inject } from '@angular/core';
import { servePictureFrom } from 'rejiggie-client/tabletop/surface/picture-store';
import { MakeReaggieFamily } from '../transport/family.s';
import { ReaggieUser } from '../transport/frames.s';
import { followsUnasked, newcomer } from '../accounts.m';
import { reaggieCredentials } from '../credentials';
import { memberOf } from './people.m';
import { roomRightsOf } from '../rights.m';
import { PushLineService } from '../follow/push-line.svc';
import { reaggieAddress } from '../origin';
import { reaggieRoom } from './room-store';

const bannedCode = 4001;
const goingAway = 1001;

const maxName = 21;

const rulesRight = 'ChangeRoomSettings';

export const peopleFamily: MakeReaggieFamily = desk => {
  const store = inject(reaggieRoom);
  const credentials = inject(reaggieCredentials);
  const address = inject(reaggieAddress);
  const pushes = inject(PushLineService);
  let { name, color } = newcomer;
  let told = '';

  const pictureAt = (file: string) => {
    const url = address.picture(file);

    if (url) servePictureFrom(url, url);

    return url;
  };
  const userIdOf = (playerId: string) => Number(playerId.slice(1));

  return {
    entering: roomId => store.enter(roomId),
    joining: () => {
      told = name + color;

      return {
        name,
        color,
        secret: credentials.secretOf(desk.roomId),
        token: credentials.token,
        bingoToken: credentials.bingoToken,
      };
    },
    sends: {
      profile: (newName, newColor) => {
        name = newName.slice(0, maxName) || newcomer.name;
        color = /^#[0-9a-f]{6}$/i.test(newColor) ? newColor : newcomer.color;

        if (!desk.ready || told === name + color) return;

        told = name + color;
        desk.send({ type: 'user', name, color });
      },
      kick: playerId => desk.send({ type: 'kick', user: userIdOf(playerId) }),
      voteKick: playerId => desk.say(`/votekickid ${userIdOf(playerId)}`),
      makeHost: playerId => desk.say(`/modid ${userIdOf(playerId)}`),
    },
    texts: {
      ready: () =>
        void pushes
          .subscription()
          .then(sub => sub && desk.send({ type: 'sub', sub }))
          .catch(() => undefined),
      users: message => {
        const users = (message['users'] as ReaggieUser[] | undefined) ?? [];

        const mayChange = store.rights().has(rulesRight);

        store.me.set(desk.me);
        store.users.set(users);
        if (store.room() && mayChange !== store.rights().has(rulesRight)) desk.tellRules();
        desk.tell(
          'onPresence',
          users.map(user => memberOf(user, pictureAt)),
        );
        // Host stays false: the host tools would ask Rejiggie's server.
        desk.tell('onAccess', {
          type: 'Access',
          sender: '',
          host: false,
          rights: roomRightsOf(store.rights()),
        });
      },
      mute: () => credentials.tellOtherTabsRecordChanged(),
      followreq: message => {
        const [id, events] = [String(message['rid']), Number(message['events'])];

        if (followsUnasked(events, credentials.freelyFollowed)) desk.say(`/acceptfollowrequest ${id}`);
        else
          store.followRequests.update(asked => [...asked, { id, from: Number(message['origin']), events }]);
      },
      upgrade: message => {
        if (typeof message['secret'] === 'string') credentials.keep(desk.roomId, message['secret']);
      },
    },
    closed: (code, reason) => {
      if (code !== bannedCode && !(code === goingAway && reason)) return false;

      desk.tell('onKicked', { type: 'Kicked', sender: '', minutes: 0, banned: true });

      return true;
    },
  };
};
