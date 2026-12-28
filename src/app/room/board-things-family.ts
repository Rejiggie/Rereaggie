import { inject } from '@angular/core';
import { SoundService } from 'rejiggie-client/sound/sound.svc';
import { MakeReaggieFamily } from '../transport/family.s';
import { effectOf } from './board-effects/effects.m';
import { isRareMeow, kittensOf, pollOpcode, readKitten, zonesOf } from './board-things.m';
import { mascotOpcode } from './mascot.m';
import { reaggieRoom } from './room-store';

export const boardThingsFamily: MakeReaggieFamily = () => {
  const store = inject(reaggieRoom);
  const sound = inject(SoundService);

  return {
    adopt: () => store.clearTable(),
    texts: {
      zones: message => {
        const question = message['question'];

        store.poll.set({ question: typeof question === 'string' ? question : '', zones: zonesOf(message) });
      },
    },
    opcodes: {
      [mascotOpcode.told]: view => {
        const effect = effectOf(view);

        if (effect && 'text' in effect) store.runningTexts.next(effect.text);
      },
      [pollOpcode.list]: view => store.kittens.set(kittensOf(view)),
      [pollOpcode.move]: view => {
        const { at, x, y } = readKitten(view);

        store.kittens.update(kittens => kittens.map((held, index) => (index === at ? { x, y } : held)));
      },
      [pollOpcode.hold]: () => sound.meow(isRareMeow()),
      [pollOpcode.release]: () => undefined,
    },
  };
};
