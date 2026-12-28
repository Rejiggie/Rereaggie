import { BoardFun } from 'rejiggie-client/board-fun/board-fun.s';
import { MakeReaggieFamily } from '../../transport/family.s';
import { effectOf } from '../board-effects/effects.m';
import { mascotOpcode } from '../mascot.m';
import { readFunny, toFun, toFunny } from './fun.m';

export const funFamily: MakeReaggieFamily = desk => {
  const { replica } = desk;

  const read = (view: DataView): BoardFun | undefined => {
    const funny = readFunny(view);

    if (funny) return toFun(replica, funny);

    const effect = effectOf(view);

    if (!effect || !('swarm' in effect)) return undefined;

    const { x, y, seed } = effect.swarm;

    return { id: -1 - (seed >>> 0), kind: 'bugs', ...replica.toBoard(x, y), scale: 1 };
  };

  return {
    sends: {
      placeFun: ({ kind, ...fun }) => {
        if (kind === 'bugs') {
          const { x, y } = replica.toRoom(fun.x, fun.y);

          desk.say(`/largebug ${Math.trunc(x)} ${Math.trunc(y)}`);
          return;
        }

        const funny = toFunny(replica, { kind, ...fun });

        if (funny) desk.send({ type: 'funny', ...funny });
      },
    },
    opcodes: {
      [mascotOpcode.told]: view => {
        const fun = read(view);

        if (fun) desk.tell('onBoardFun', fun);
      },
    },
  };
};
