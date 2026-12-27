import '@angular/compiler';
import { LOCALE_ID, Injector, runInInjectionContext, signal, ɵINJECTOR_SCOPE } from '@angular/core';
import { ArtService } from 'rejiggie-client/art/art.svc';
import { LastRoomsService } from 'rejiggie-client/last-rooms/last-rooms.svc';
import { ScriptRunnerService } from 'rejiggie-client/scripts/script-runner.svc';
import { PersonService } from 'rejiggie-client/identity/person.svc';
import { RoomService } from 'rejiggie-client/services/room.svc';
import { RoomAddressService } from 'rejiggie-client/services/room-address.svc';
import { LaidPuzzle, NewReaggieRoom, StagedReaggie, fieldsOf } from '../app/making.m';
import { ReaggieDraftService } from '../app/new-room-draft.svc';
import { ReaggieServerService } from '../app/server.svc';
import { fakeRunner } from './fake-runner';

export interface Asked {
  room: NewReaggieRoom;
  puzzles: readonly LaidPuzzle[];
  staged: readonly StagedReaggie[];
}

export const picture = (part: Partial<StagedReaggie> = {}): StagedReaggie => ({
  pieceTarget: 24,
  pieceAspect: 1,
  width: 800,
  height: 450,
  picture: 'one',
  ...part,
});

export function fakeDraft(staged: StagedReaggie[] = [picture()], runner = fakeRunner()) {
  const asked: Asked[] = [];
  const server = {
    uploads: signal([]),
    make: (room: NewReaggieRoom, puzzles: readonly LaidPuzzle[], all: readonly StagedReaggie[]) => {
      asked.push({ room, puzzles, staged: all });

      return Promise.resolve({ id: 'made' });
    },
  };

  Object.assign(globalThis, { addEventListener: () => undefined });

  const injector = Injector.create({
    providers: [
      { provide: ɵINJECTOR_SCOPE, useValue: 'root' },
      { provide: LOCALE_ID, useValue: 'en-US' },
      { provide: ReaggieServerService, useValue: server },
      { provide: ScriptRunnerService, useValue: runner },
      { provide: ArtService, useValue: { url: (_folder: string, name: string) => name } },
      ...[LastRoomsService, PersonService, RoomAddressService, RoomService].map(provide => ({
        provide,
        useValue: {},
      })),
    ],
  });
  const draft = runInInjectionContext(injector, () => new ReaggieDraftService());

  draft.begin();
  draft.seed = 42;
  draft.staged = staged;

  return { draft, asked, injector };
}

export async function sentFor(
  { draft, asked }: ReturnType<typeof fakeDraft>,
  random: () => number = () => 0.5,
): Promise<Record<string, string>> {
  const made = await draft.create();
  const last = asked.at(-1);

  if (!last || 'failure' in made) throw new Error('failure' in made ? made.failure : 'nothing asked');

  return fieldsOf(last.room, last.puzzles, last.staged, random);
}
