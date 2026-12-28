import { helperHeight } from 'rejiggie-client/helper/helper.m';
import { HelperState } from 'rejiggie-client/shapes/hub.s';
import { MakeReaggieFamily } from '../transport/family.s';
import { playerIdOf } from '../transport/replica.m';
import { encodeMascotAt, encodeMascotPat, mascotOpcode, newMascot, readMascot } from './mascot.m';

/** Half of her height, which is three quarters of Rejiggie's here (styles.scss). */
const feetBelow = (helperHeight * 0.75) / 2;

export const mascotFamily: MakeReaggieFamily = desk => {
  const mascots = new Map<number, HelperState>();
  const me = () => playerIdOf(desk.me);

  const change = (id: number, change: Partial<HelperState>) => {
    const held = mascots.get(id);

    if (!held) return;

    const mascot = { ...held, ...change };

    mascots.set(id, mascot);
    if (desk.ready && (mascot.x || mascot.y)) desk.tell('onHelper', mascot);
  };

  const forget = () => mascots.clear();

  const put = (opcode: 0xab | 0xac | 0xad, id: number, x: number, y: number) => {
    const at = desk.replica.toRoom(x, y - feetBelow);

    desk.send(encodeMascotAt(opcode, id, at.x, at.y));
    change(
      id,
      opcode === mascotOpcode.drop
        ? { x, y, heldBy: null, state: 'land' }
        : { x, y, heldBy: me(), state: 'held' },
    );
  };

  return {
    entering: forget,
    adopt: forget,
    state: () => ({ helpers: [...mascots.values()] }),
    sends: {
      callHelper: () => desk.say('/spawn'),
      dismissHelper: () => desk.say('/sudoku'),
      feedHelper: (id, cakes) => desk.say(`/feed ${cakes} ${id}`),
      holdHelper: (id, x, y) => put(mascotOpcode.pick, id, x, y),
      moveHelper: (id, x, y) => put(mascotOpcode.move, id, x, y),
      dropHelper: (id, x, y) => put(mascotOpcode.drop, id, x, y),
      patHelper: (id, patting) => {
        desk.send(encodeMascotPat(id, patting));
        change(id, { patters: patting ? [me()] : [], state: patting ? 'pat' : 'idle' });
      },
    },
    texts: {
      ready: () => {
        if (mascots.size) setTimeout(() => desk.tellState());
      },
    },
    opcodes: {
      [mascotOpcode.told]: view => {
        const news = readMascot(view);

        switch (news?.kind) {
          case 'called':
            mascots.set(news.id, newMascot(news.id, news.costume));
            break;
          case 'gone':
            if (mascots.delete(news.id)) desk.tell('onHelperGone', news.id);
            break;
          case 'mood':
            change(news.id, { state: news.mood, dir: news.dir });
            break;
          case 'at': {
            const { x, y } = desk.replica.toBoard(news.x, news.y);

            change(news.id, { x, y: y + feetBelow, ...(news.mood ? { state: news.mood } : {}) });
            break;
          }
          case 'mine':
            change(news.id, { owner: me() });
        }
      },
    },
  };
};
