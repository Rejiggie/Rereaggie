import '@angular/compiler';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Injector, runInInjectionContext } from '@angular/core';
import { reaggieAddress } from '../../app/origin';
import { SoloRoomsService } from '../../app/solo/solo-rooms.svc';
import { SoloTable } from '../../app/solo/solo-table.m';
import { SoloRoom } from '../../app/solo/solo.s';
import { encodeJoin } from '../../app/transport/codec.m';
import { FakeDatabase, fakeIndexedDb } from './fake-database';

const { room, file } = JSON.parse(readFileSync(join(__dirname, 'stored-room.json'), 'utf8')) as {
  room: SoloRoom;
  file: string;
};
const [picture] = room.pictures;

describe('the rooms for one', () => {
  let database: FakeDatabase;
  let own: Map<string, string>;
  let rooms: SoloRoomsService;

  beforeEach(() => {
    database = fakeIndexedDb({
      rooms: new Map([[room.id, structuredClone(room)]]),
      pictures: new Map([[picture, new Blob(['still'], { type: 'image/png' })]]),
    });
    own = new Map();
    rooms = runInInjectionContext(
      Injector.create({ providers: [{ provide: reaggieAddress, useValue: { own } }] }),
      () => new SoloRoomsService(),
    );
  });

  afterEach(() => delete (globalThis as Record<string, unknown>)['indexedDB']);

  it('that a browser already has are listed, opened and played on', async () => {
    await rooms.list();
    expect(database.opened).toEqual(['rejiggie-solo 1']);
    expect(rooms.rooms()).toMatchObject([{ id: room.id, name: 'Vesper', pieces: 6 }]);

    const opened = await rooms.open(room.id);

    expect(opened).toEqual(room);
    expect(own.get(picture)).toMatch(/^blob:/);

    const table = new SoloTable(opened!);

    expect(table.hear(encodeJoin(room.id, { name: 'Juno', color: '#112233' } as never), 0)).not.toEqual([]);

    await rooms.save(table.room);
    expect((await rooms.open(room.id))?.notes).toMatchObject([{ text: 'sky' }]);
  });

  it('come out of a file that was saved before, beside the room it came from', async () => {
    expect(await rooms.fromFile(new Blob([Buffer.from(file, 'base64')]))).toBe(true);
    expect(rooms.rooms()).toHaveLength(2);

    const { id } = rooms.rooms()!.find(listed => listed.id !== room.id)!;
    const copy = await rooms.open(id);

    expect(copy?.facts.groups).toMatchObject(room.facts.groups);
    expect(copy?.facts.sets[0].image).toBe(copy?.pictures[0]);
    expect(own.has(copy!.pictures[0])).toBe(true);
  });

  it('let go of their pictures when they are deleted', async () => {
    await rooms.open(room.id);
    await rooms.remove(room.id);

    expect(own.size).toBe(0);
    expect([...database.stores.values()].map(({ size }) => size)).toEqual([0, 0]);
  });

  it('are kept by a page that is going away without waiting for an answer', async () => {
    await rooms.save(room, true);
    expect(database.asked).toEqual([`put ${room.id}`, 'commit']);
  });

  it('are read again after the browser closed their storage', async () => {
    await rooms.list();
    await rooms.list();
    expect(database.opened).toHaveLength(1);

    database.close();
    await rooms.list();
    expect(database.opened).toHaveLength(2);
  });
});
