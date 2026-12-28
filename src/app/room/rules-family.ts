import { inject } from '@angular/core';
import { MakeReaggieFamily } from '../transport/family.s';
import { ReaggieFlags, flagsOf, rulesOf } from './rules.m';
import { ReaggieRoomFacts, reaggieRoom } from './room-store';

export const rulesFamily: MakeReaggieFamily = desk => {
  const store = inject(reaggieRoom);
  let flags: ReaggieFlags = {};

  const read = (room: ReaggieRoomFacts | undefined) => {
    store.room.set(room);
    flags = flagsOf({ ...room }, flags);
  };

  const times = () => {
    const { startTime, endTime } = store.room() ?? {};

    return {
      startedAtUtc: startTime ? new Date(startTime).toISOString() : undefined,
      scoredAtUtc: endTime ? new Date(endTime).toISOString() : undefined,
    };
  };

  return {
    entering: () => (flags = {}),
    adopt: room => read(room),
    resynced: room => read({ nsfw: store.room()?.nsfw, ...room }),
    settings: () => rulesOf(flags, store.room(), store.rights().has('ChangeRoomSettings')),
    state: () => ({ ...times(), nowUtc: new Date().toISOString() }),
    sends: { restore: sequence => store.goBackAsked.next(sequence) },
    texts: {
      update: message => {
        const change = (message['room'] as Partial<ReaggieRoomFacts> | undefined) ?? {};

        read({ ...store.room(), ...change } as ReaggieRoomFacts);
        desk.tellRules();

        if (change.startTime || change.endTime) desk.tell('onScores', times());
      },
    },
  };
};
