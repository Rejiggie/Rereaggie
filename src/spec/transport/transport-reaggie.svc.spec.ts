import '@angular/compiler';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Injector, runInInjectionContext, ɵINJECTOR_SCOPE } from '@angular/core';
import { Area } from 'rejiggie-client/shapes/area.s';
import { ChatLine, PiecePlacement, RoomMember, RoomSnapshot } from 'rejiggie-client/shapes/hub.s';
import { Cut } from 'rejiggie-client/tabletop/cut/cut.m';
import { pieceOutline } from 'rejiggie-client/tabletop/cut/outline.m';
import { cutBoard } from 'rejiggie-client/tabletop/piece/piece.m';
import { pictureUrl } from 'rejiggie-client/tabletop/surface/picture-store';
import { ConnectionService } from 'rejiggie-client/tabletop/transport/connection.svc';
import { boardFamily } from '../../app/transport/board-family.m';
import { MakeReaggieFamily } from '../../app/transport/family.s';
import { ReaggieAddress } from '../../app/address.m';
import { reaggieAddress, reaggieOrigin } from '../../app/origin';
import { reaggieRoom, ReaggieRoomStore } from '../../app/room/room-store';
import { reaggieFamilies, ReaggieHubService, reaggieSocket } from '../../app/transport/transport-reaggie.svc';
import { FakeHub } from '../fake-hub';

interface Recording {
  room: string;
  cols: number;
  rows: number;
  watcherId: number;
  actorId: number;
  frames: { t: number; text?: string; binary?: string }[];
}

function recording(name = 'recorded-room'): Recording {
  return JSON.parse(readFileSync(join(__dirname, `../fixtures/${name}.json`), 'utf8')) as Recording;
}

function frameData(frame: Recording['frames'][number]): string | ArrayBuffer {
  if (frame.text !== undefined) return frame.text;

  return new Uint8Array(Buffer.from(frame.binary ?? '', 'base64')).buffer;
}

class FakeSocket {
  binaryType = 'blob';
  readonly sent: (string | ArrayBuffer)[] = [];
  closed = false;
  onopen?: () => void;
  onmessage?: (event: { data: string | ArrayBuffer }) => void;
  onclose?: (event: { code: number; reason?: string; wasClean?: boolean }) => void;
  onerror?: () => void;

  constructor(readonly url: string) {}

  send(data: string | ArrayBuffer) {
    this.sent.push(data);
  }

  close() {
    this.closed = true;
  }

  receive(data: string | ArrayBuffer) {
    this.onmessage?.({ data });
  }
}

describe('ReaggieHubService', () => {
  let sockets: FakeSocket[];
  let store: ReaggieRoomStore;
  let hubs: ReaggieHubService[];

  const hubFor = (
    origin = 'http://localhost:5080',
    families?: MakeReaggieFamily[],
    address?: ReaggieAddress,
  ) => {
    const injector = Injector.create({
      providers: [
        { provide: ɵINJECTOR_SCOPE, useValue: 'root' },
        { provide: reaggieOrigin, useValue: origin },
        ...(families ? [{ provide: reaggieFamilies, useValue: families }] : []),
        ...(address ? [{ provide: reaggieAddress, useValue: address }] : []),
        {
          provide: reaggieSocket,
          useValue: (url: string) => {
            const socket = new FakeSocket(url);

            sockets.push(socket);

            return socket as unknown as WebSocket;
          },
        },
      ],
    });

    store = injector.get(reaggieRoom);

    const hub = runInInjectionContext(injector, () => new ReaggieHubService());

    hubs.push(hub);

    return hub;
  };

  afterEach(() => hubs.forEach(hub => hub.stopConnection()));

  beforeEach(() => {
    sockets = [];
    hubs = [];
    global['requestAnimationFrame'] = () => 0;
  });

  const play = async (hub: ReaggieHubService) => {
    const connected = hub.startConnection('mxv1cp');
    const socket = sockets[0];
    const frames = recording().frames;

    socket.onopen?.();

    for (const frame of frames.slice(0, 5)) socket.receive(frameData(frame));

    await connected;

    for (const frame of frames.slice(5)) socket.receive(frameData(frame));

    return socket;
  };

  it('follows the recorded room', async () => {
    const hub = hubFor();
    const states: RoomSnapshot[] = [];
    const grabs: [string[], string][] = [];
    const drops: [PiecePlacement[], string, number][] = [];
    const locks: string[][] = [];
    const chat: ChatLine[] = [];
    const members: RoomMember[][] = [];

    hub.onState(state => states.push(state));
    hub.onGrabs((ids, sender) => grabs.push([ids, sender]));
    hub.onDrops((placements, sender, sequence) => drops.push([placements, sender, sequence]));
    hub.onLock(ids => locks.push(ids));
    hub.onChat(line => chat.push(line));
    hub.onPresence(list => members.push(list));

    const socket = await play(hub);

    expect(socket.url).toBe('ws://localhost:5080/ws');
    expect(hub.clientId).toBe('r1');
    expect(states).toHaveLength(1);
    expect(states[0].pieces).toHaveLength(24);
    expect(grabs.map(([ids, sender]) => [ids.length, sender])).toEqual([
      [1, 'r2'],
      [1, 'r2'],
      [1, 'r2'],
      [1, 'r2'],
    ]);
    expect(drops.map(([placements]) => placements.length)).toEqual([1, 1, 2, 2, 1, 2]);
    expect(drops.map(([, , sequence]) => sequence)).toEqual([2, 3, 4, 5, 6, 8]);
    expect(locks).toEqual([['p-1-0']]);
    expect(chat).toMatchObject([{ sender: 'r2', name: 'k-actor', text: 'hello from k', sequence: 7 }]);
    expect(members.at(-1)).toEqual([
      expect.objectContaining({ id: 'r1', name: 'k-watch', transport: 'outside' }),
    ]);
    expect(hub.unread.size).toBe(0);
    expect(hub.refusal()).toBeUndefined();
  });

  it('sends the join and heartbeat answers and nothing else while the player does nothing', async () => {
    const socket = await play(hubFor());

    expect(socket.sent).toHaveLength(3);
    expect(JSON.parse(socket.sent[0] as string)).toMatchObject({ type: 'user', room: 'mxv1cp', secret: '' });

    for (const answer of socket.sent.slice(1)) {
      const view = new DataView(answer as ArrayBuffer);

      expect([view.byteLength, view.getUint8(0), view.getUint16(1, true)]).toEqual([11, 0x0b, 1]);
    }
  });

  it('reads how far its clock is off from the fourth byte of a heartbeat', async () => {
    const hub = hubFor();
    const socket = await play(hub);
    const minute = new DataView(new ArrayBuffer(11));

    expect(hub['_ahead']).toBe(-0.3935546875);

    minute.setUint8(0, 0x0b);
    minute.setFloat64(3, 60_000, true);
    socket.receive(minute.buffer);
    socket.receive(new Uint8Array([0x0b, 0, 0]).buffer);

    expect(hub['_ahead']).toBe(60_000);
  });

  it.each([1000, 1001, 1006, 1009, 1013])('takes a close with %i for a lost connection', async code => {
    const hub = hubFor();
    const told: string[] = [];

    hub.onKicked(() => told.push('kicked'));
    hub.onClosed(() => told.push('closed'));
    (await play(hub)).onclose?.({ code, reason: '', wasClean: code !== 1006 });

    expect(told).toEqual(['closed']);
  });

  it('tries once more, and no sooner, when the room cannot be read before it is ready', async () => {
    const hub = hubFor();
    const connected = hub.startConnection('mxv1cp');

    sockets[0].onopen?.();
    sockets[0].receive(new Uint8Array([0x70, 0xff, 0, 0, 0]).buffer);

    expect(sockets).toHaveLength(1);
    expect(sockets[0].closed).toBe(true);

    sockets[0].onclose?.({ code: 1005, reason: '' });

    await expect(connected).rejects.toThrow('closed');
    expect([hub.refusal(), hub.said()]).toEqual(['closed', '']);
  });

  it('takes a close with 1001 and a reason for a ban from the whole site', async () => {
    const hub = hubFor();
    const told: unknown[] = [];

    hub.onKicked(event => told.push(event.banned));
    hub.onClosed(() => told.push('closed'));
    (await play(hub)).onclose?.({ code: 1001, reason: 'Vandalism', wasClean: true });

    expect(told).toEqual([true]);
    expect(hub.said()).toBe('Vandalism');
  });

  it("keeps the server's reason while it tries again, until the room opens", async () => {
    const hub = hubFor();

    (await play(hub)).onclose?.({ code: 4003, reason: 'Room is pending verification', wasClean: true });

    const again = hub.startConnection('mxv1cp');

    expect(hub.said()).toBe('Room is pending verification');

    for (const frame of recording().frames.slice(0, 5)) sockets[1].receive(frameData(frame));

    await again;

    expect(hub.said()).toBe('');
  });

  it('takes a close with 4001 for a ban', async () => {
    const hub = hubFor();
    const told: unknown[] = [];

    hub.onKicked(event => told.push(event.banned));
    hub.onClosed(() => told.push('closed'));
    (await play(hub)).onclose?.({ code: 4001, reason: 'Banned', wasClean: true });

    expect(told).toEqual([true]);
  });

  it('connects to nothing but a local server', async () => {
    for (const origin of ['https://jiggie.fun', 'http://ws.jiggie.fun', 'http://192.168.1.5:5080']) {
      await expect(hubFor(origin).startConnection('abc123')).rejects.toThrow('local server');
    }

    expect(sockets).toHaveLength(0);
  });

  describe('on their own site', () => {
    const theirs = () =>
      hubFor('https://jiggie.fun', undefined, new ReaggieAddress('https://jiggie.fun', 'jiggie.fun'));
    const urls = () => sockets.map(({ url }) => url);
    const [direct, ordinary] = ['wss://ws.jiggie.fun/ws', 'wss://jiggie.fun/ws'];

    it('takes the ordinary way at once when the direct line cannot be opened, and from then on', () => {
      const hub = theirs();

      void hub.startConnection('abc123').catch(() => undefined);
      expect(urls()).toEqual([direct]);
      sockets[0].onclose?.({ code: 1006 });
      expect(urls()).toEqual([direct, ordinary]);
      sockets[1].onopen?.();
      expect(JSON.parse(sockets[1].sent[0] as string)).toMatchObject({ room: 'abc123' });

      void hub.startConnection('def456').catch(() => undefined);
      expect(urls()).toEqual([direct, ordinary, ordinary]);
      hub.stopConnection();
    });

    it('waits three seconds for a direct line that says nothing', () => {
      jest.useFakeTimers();

      const hub = theirs();

      void hub.startConnection('abc123').catch(() => undefined);
      jest.advanceTimersByTime(2_999);
      expect(urls()).toEqual([direct]);
      jest.advanceTimersByTime(1);
      expect(urls()).toEqual([direct, ordinary]);
      expect(sockets[0].closed).toBe(true);
      hub.stopConnection();
      jest.useRealTimers();
    });

    it('comes back to no room that was left while the direct line was tried', () => {
      jest.useFakeTimers();

      const hub = theirs();

      void hub.startConnection('abc123').catch(() => undefined);
      hub.stopConnection(true);
      sockets[0].onclose?.({ code: 1006 });
      jest.advanceTimersByTime(20_000);
      expect(urls()).toEqual([direct]);
      jest.useRealTimers();
    });

    it('takes what a line that opened says as the answer', async () => {
      const hub = theirs();
      const joining = hub.startConnection('abc123');

      sockets[0].onopen?.();
      sockets[0].onclose?.({ code: 1000, reason: 'Full' });
      await expect(joining).rejects.toThrow('closed');
      expect(urls()).toEqual([direct]);
      hub.stopConnection();
    });
  });

  it('opens a room by any address their server gives, and none that is no address', async () => {
    const hub = hubFor();

    for (const id of ["Juno's room", 'v1.0', 'caf\u00e9']) {
      void hub.startConnection(id).catch(() => undefined);
      sockets.at(-1)!.onopen?.();
      expect(JSON.parse(sockets.at(-1)!.sent[0] as string)).toMatchObject({ room: id });
    }

    const opened = sockets.length;

    for (const id of ['', 'a/b', 'a?b', 'a#b', 'a\nb', 'a'.repeat(41)])
      await expect(hub.startConnection(id)).rejects.toThrow('Not a Reaggie room id');

    expect(sockets).toHaveLength(opened);
    hub.stopConnection();
  });

  it('forgets the notes and the poll with the connection, and shows those that are still there', async () => {
    const hub = hubFor();
    const frames = recording().frames;
    const region = [
      [0, 0],
      [9, 9],
    ];
    const notes = (text: string) =>
      JSON.stringify({ type: 'notes', notes: [{ id: 1, text, color: '#ffffff', align: 'center', region }] });
    const socket = await play(hub);
    let areas: readonly Area[] = [];

    hub.onAreas(told => (areas = told));
    socket.receive(notes('old'));
    socket.receive(JSON.stringify({ type: 'zones', question: 'Tea?', zones: [['yes', region]] }));
    expect(areas).toMatchObject([{ id: 'note-1', name: 'old', color: '#ffffff' }]);
    expect(store.poll().zones).toHaveLength(1);

    hub.rejoin();
    frames.slice(0, 4).forEach(frame => sockets[1].receive(frameData(frame)));
    expect(store.poll().zones).toHaveLength(0);

    sockets[1].receive(notes('new'));
    sockets[1].receive('{"type":"ready"}');
    expect(areas.map(({ name }) => name)).toEqual(['new']);
    hub.stopConnection();
  });

  it('sends a drawn note as commands, and keeps the answers to them out of the chat', async () => {
    const hub = hubFor();
    const socket = await play(hub);
    const said = () => socket.sent.filter(sent => typeof sent === 'string' && sent.includes('note'));
    const lines: string[] = [];
    let areas: readonly Area[] = [];

    hub.onAreas(told => (areas = told));
    hub.onChat(({ text }) => lines.push(text));
    hub.area({ id: 'mine', x: 100, y: 100, w: 300, h: 200, by: '' });
    expect(said()).toHaveLength(1);
    expect(areas).toMatchObject([{ id: 'mine', x: 100, y: 100, w: 300, h: 200, color: '#ffffff' }]);
    expect(areas[0]).not.toHaveProperty('name');

    hub.area({ ...areas[0], name: 'sky' });
    expect(said()).toHaveLength(1);
    hub.removeArea('mine');

    const [, ax, ay, bx, by] = /addnote (-?\d+) (-?\d+) (-?\d+) (-?\d+) \u200b/
      .exec(String(said()[0]))!
      .map(Number);
    const region = [
      [ax, ay],
      [bx, by],
    ];

    socket.receive(
      JSON.stringify({ type: 'notes', notes: [{ id: 7, text: '\u200b', color: '#ffffff', region }] }),
    );
    expect(String(said()[1])).toContain('/delnote 7');
    expect(areas).toEqual([]);

    const answer = (message: string) =>
      socket.receive(JSON.stringify({ type: 'chat', id: 0, name: 'System', color: '#fff', message }));

    answer('Note 7 deleted.');
    answer('Note 8 deleted.');
    expect(lines).toEqual(['Note 8 deleted.']);
    hub.stopConnection();
  });

  it('lets go of the pieces once the room is left for good, and has them again on coming back', async () => {
    const hub = hubFor();

    await play(hub);

    const groups = hub.replica.groups().length;
    const { length: puzzles } = hub.replica.puzzles;

    hub.stopConnection();
    expect(hub.replica.groups()).toHaveLength(groups);

    hub.stopConnection(true);
    expect(hub.replica.groups()).toEqual([]);
    expect([hub.replica.room, hub.replica.puzzles, hub.replica.cuts]).toEqual([undefined, [], []]);

    const back = hub.startConnection('mxv1cp');

    sockets[1].onopen?.();
    recording().frames.forEach(frame => sockets[1].receive(frameData(frame)));
    await back;

    expect(groups).toBeGreaterThan(0);
    expect(hub.replica.groups()).toHaveLength(groups);
    expect(hub.replica.puzzles).toHaveLength(puzzles);
    hub.stopConnection();
  });

  it('keeps what is said while it joins again, and sends it once', async () => {
    const hub = hubFor();

    await play(hub);
    hub.rejoin();
    hub.chat('one moment');
    recording()
      .frames.slice(0, 5)
      .forEach(frame => sockets[1].receive(frameData(frame)));
    await new Promise(resolve => setTimeout(resolve));

    const said = sockets.map(({ sent }) => sent.filter(data => String(data).includes('one moment')).length);

    expect(said).toEqual([0, 1]);
    hub.stopConnection();
  });

  describe('a line that the room does not say back', () => {
    const echo = (message: string) =>
      JSON.stringify({ type: 'chat', id: 1, mid: 95, ts: Date.now(), name: 'k-watch', color: '', message });

    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    it('is said again when it got lost with the connection, unless the room has it or hears it after all', async () => {
      const hub = hubFor();

      await play(hub);
      hub.chat('in their log');
      hub.chat('lost');
      hub.chat('late');
      hub.rejoin();

      const frames = recording().frames.map(frameData);
      const ready = frames.findIndex(data => typeof data === 'string' && data.includes('"type":"ready"'));
      const second = sockets[1];

      second.onopen?.();
      for (const data of frames.slice(0, ready)) second.receive(data);
      second.receive(echo('in their log'));
      second.receive(frames[ready]);
      jest.advanceTimersByTime(500);
      second.receive(echo('late'));
      jest.advanceTimersByTime(5000);

      expect(saidOn(second)).toEqual(['lost']);
    });

    it('is said again, once, when it waited out a silence with others', async () => {
      const hub = hubFor();
      const socket = await play(hub);

      jest.advanceTimersByTime(3000);
      hub.chat('one');
      hub.chat('two');
      jest.advanceTimersByTime(6000);
      socket.receive(echo('one'));
      hub.chat('just after');
      expect(saidOn(socket)).toEqual(['one', 'two', 'just after']);

      for (let seconds = 0; seconds < 60; seconds++) {
        jest.advanceTimersByTime(1000);
        socket.receive(echo('of somebody else'));
      }

      expect(saidOn(socket)).toEqual(['one', 'two', 'just after', 'two', 'just after']);
    });
  });

  it('skips the song that plays by no number, which could name another copy of it', async () => {
    const hub = hubFor();
    const socket = await play(hub);

    hub.skip(0);
    expect(JSON.parse(socket.sent.at(-1) as string)).toEqual({ type: 'chat', message: '/plskip' });
    hub.unqueue(2);
    expect(JSON.parse(socket.sent.at(-1) as string)).toEqual({ type: 'chat', message: '/plskip 2' });
  });

  it('sends no edit that their server would cut, and says so', async () => {
    const hub = hubFor();
    const chat: ChatLine[] = [];

    hub.onChat(line => chat.push(line));

    const socket = await play(hub);

    socket.receive('{"type":"chat","id":1,"mid":90,"ts":5,"name":"k-watch","color":"","message":"hi"}');

    const { sequence } = chat.at(-1)!;
    const before = socket.sent.length;

    hub.edit(sequence, 'a'.repeat(301));
    expect(socket.sent).toHaveLength(before);
    expect(chat.at(-1)!.text).toContain("wasn't saved");

    hub.edit(sequence, 'a\n\nb\nc\nd');
    expect(socket.sent).toHaveLength(before);
    expect(chat.at(-1)!.text).toContain('4 lines');

    hub.edit(sequence, 'a'.repeat(300));
    hub.edit(sequence, 'a\n\nb\nc');
    expect(socket.sent).toHaveLength(before + 2);
  });

  const saidOn = (socket: FakeSocket) =>
    socket.sent.flatMap(data => {
      const text = typeof data === 'string' ? (JSON.parse(data) as Record<string, unknown>) : {};

      return text['type'] === 'chat' ? [text['message']] : [];
    });

  it.each([
    ['/s\nmeet at noon', '/s meet at noon'],
    ['/S meet\n\nat noon', '/s meet at noon'],
    ['/Whisper Juno;meet at noon', '/whisper Juno;meet at noon'],
    ['/whisper\nJuno;meet at noon', '/whisper Juno;meet at noon'],
  ])('sends %j as the command their server knows', async (typed, sent) => {
    const hub = hubFor();
    const socket = await play(hub);

    hub.chat(typed);
    expect(saidOn(socket)).toEqual([sent]);
  });

  it('sends every row of a long message', async () => {
    const hub = hubFor();
    const socket = await play(hub);

    hub.chat('a\n\nb\nc\nd\ne');
    expect(saidOn(socket)).toEqual(['a\n\nb\nc', 'd\ne']);
  });

  describe('with a scratch card', () => {
    const kept = new Map<string, string>();
    const before = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
    const start = '{"type":"scratch-card","status":"start"}';
    const cat = '{"type":"scratch-card","choice":2,"val":1}';
    const line = (over: object) =>
      JSON.stringify({ type: 'chat', id: 3, name: 'System', color: '', message: 'No card to play', ...over });

    beforeEach(() => {
      kept.clear();
      Object.defineProperty(globalThis, 'sessionStorage', {
        configurable: true,
        value: {
          getItem: (key: string) => kept.get(key) ?? null,
          setItem: (key: string, text: string) => kept.set(key, text),
          removeItem: (key: string) => kept.delete(key),
        },
      });
    });

    afterEach(() => {
      if (before) Object.defineProperty(globalThis, 'sessionStorage', before);
      else Reflect.deleteProperty(globalThis, 'sessionStorage');
    });

    it('asks for no other one while it is unfinished, also after a reload', async () => {
      const first = await play(hubFor());

      first.receive(start);
      first.receive(cat);
      sockets = [];

      const hub = hubFor();
      const socket = await play(hub);

      expect(store.ticket()?.faces[2]).toBe('cat');

      hub.chat('/card');
      hub.chat('/Card');
      expect(saidOn(socket)).toEqual([]);

      socket.receive('{"type":"scratch-card","choice":0,"val":0,"status":"draw"}');
      hub.chat('/card');
      expect(saidOn(socket)).toEqual(['/card']);
    });

    it('has it again after a visit to another room', async () => {
      const socket = await play(hubFor());

      socket.receive(start);
      socket.receive(cat);
      store.enter('other');
      expect(store.ticket()).toBeUndefined();
      store.enter('mxv1cp');
      expect(store.ticket()?.faces[2]).toBe('cat');
    });

    it('loses it by a word of the server, not by one of a player called System', async () => {
      const socket = await play(hubFor());

      socket.receive(start);
      socket.receive(line({ mid: 90, ts: 5 }));
      socket.receive(line({ ts: 5 }));
      expect(store.ticket()).toBeDefined();

      socket.receive(line({}));
      expect(store.ticket()).toBeUndefined();
    });
  });

  it('knows that the room was made private or public by a word of the server, not by one of a player', async () => {
    const socket = await play(hubFor());
    const say = (message: string, over: object = {}) =>
      socket.receive(
        JSON.stringify({ type: 'chat', id: 0, name: 'System', color: '#fff', message, ...over }),
      );

    say('This room is now public');
    expect(store.room()?.key).toBe('');
    say('This room is now private', { mid: 90, ts: 5 });
    say('This room is now private', { name: 'Vesper' });
    expect(store.room()?.key).toBe('');
    say('This room is now private');
    expect(store.room()?.key).toBeNull();
  });

  it('fails when the room does not exist', async () => {
    const hub = hubFor();
    const connected = hub.startConnection('nope00');

    sockets[0].onopen?.();
    sockets[0].receive('{"type":"noroom"}');

    await expect(connected).rejects.toThrow('No such Reaggie room');
    expect(sockets[0].closed).toBe(true);
    expect(hub.refusal()).toBe('missing');
  });

  it('says a room was deleted when it is gone after a lost connection, and not when it was never there', async () => {
    const hub = hubFor();
    const deleted = jest.fn();

    hub.onDeleted(deleted);

    const never = hub.startConnection('nope00');

    sockets[0].onclose?.({ code: 1013, reason: 'No such room' });

    await expect(never).rejects.toThrow('No such Reaggie room');
    expect(hub.refusal()).toBe('missing');
    expect(deleted).not.toHaveBeenCalled();

    sockets.length = 0;
    (await play(hub)).onclose?.({ code: 1006 });

    const again = hub.startConnection('mxv1cp');

    sockets[1].onclose?.({ code: 1013, reason: 'No such room' });

    await expect(again).rejects.toThrow('No such Reaggie room');
    expect(deleted).toHaveBeenCalledTimes(1);
  });

  it('enters a room that its server put to rest once more, and calls it deleted only when it is gone', async () => {
    const hub = hubFor();
    const told: string[] = [];

    hub.onDeleted(() => told.push('deleted'));
    hub.onKicked(() => told.push('kicked'));
    hub.onClosed(() => told.push('closed'));

    const socket = await play(hub);
    const room = JSON.stringify({
      type: 'room',
      room: { ...hub.replica.room, groups: hub.replica.groups() },
    });

    jest.useFakeTimers();

    try {
      socket.receive('{"type":"noroom"}');
      socket.onclose?.({ code: 1000, reason: '', wasClean: true });
      expect(sockets).toHaveLength(1);
      jest.advanceTimersByTime(1000);
      expect(sockets).toHaveLength(2);

      sockets[1].receive(room);
      sockets[1].receive('{"type":"ready"}');
      expect(hub.ready).toBe(true);
      expect(told).toEqual([]);

      sockets[1].receive('{"type":"noroom"}');
      jest.advanceTimersByTime(1000);
      sockets[2].onclose?.({ code: 1013, reason: 'No such room' });
      expect(told).toEqual(['deleted']);
    } finally {
      jest.useRealTimers();
      hub.stopConnection();
    }
  });

  it('keeps who holds a piece through a resync, and forgets it with the connection', async () => {
    const hub = hubFor();
    const socket = await play(hub);
    const room = JSON.stringify({
      type: 'room',
      room: { ...hub.replica.room, groups: hub.replica.groups() },
    });

    hub.replica.group(3)!.dragged = 2;
    socket.receive(room);

    expect(hub.replica.group(3)!.dragged).toBe(2);

    hub.rejoin();
    sockets[1].receive(room);

    expect(hub.replica.group(3)!.dragged).toBeUndefined();
    sockets[1].receive('{"type":"ready"}');
    hub.stopConnection();
  });

  it('takes another account over the open connection, and none in a room without names', async () => {
    const hub = hubFor(undefined, [boardFamily, () => ({ joining: () => ({ token: 'spec-account' }) })]);
    const socket = await play(hub);
    const before = socket.sent.length;

    hub.useAccount();

    expect(socket.sent.slice(before).map(text => JSON.parse(text as string) as unknown)).toEqual([
      { type: 'token', token: 'spec-account' },
    ]);
    expect(sockets).toHaveLength(1);

    hub.replica.update({ anon: true });
    hub.useAccount();

    expect(socket.sent).toHaveLength(before + 1);
  });

  it('sends no whisper to somebody who left, and says so', async () => {
    const hub = hubFor();
    const chat: ChatLine[] = [];

    hub.onChat(line => chat.push(line));

    const socket = await play(hub);
    const before = socket.sent.length;

    hub.whisper('r2', 'bye');

    expect(socket.sent).toHaveLength(before);
    expect(chat.at(-1)?.text).toContain("They've left the room");
  });

  it('sends words as words and a whisper as a message of its own, whatever commands they name', async () => {
    const hub = hubFor();
    const socket = await play(hub);
    const before = socket.sent.length;

    socket.receive(
      JSON.stringify({
        type: 'users',
        users: [
          { id: 1, name: 'Juno', color: '#112233' },
          { id: 5, name: 'Vesper', color: '#445566' },
        ],
      }),
    );
    hub.whisper('r5', 'type /lock');
    hub.send({ type: 'chat', message: '/del deletes the room' });
    hub.chat('/title Tea /del');

    expect(socket.sent.slice(before).map(data => JSON.parse(data as string) as unknown)).toEqual([
      { type: 'whisperid', id: 5, msg: ';type /lock' },
      { type: 'chat', message: '\u2215del deletes the room' },
      { type: 'chat', message: '/title Tea \u2215del' },
    ]);
  });

  it('deletes all of the player whose line was pressed, not of a namesake', async () => {
    const hub = hubFor();
    const states: RoomSnapshot[] = [];

    hub.onState(state => states.push(state));

    const connected = hub.startConnection('mxv1cp');
    const [socket] = sockets;

    socket.onopen?.();
    recording()
      .frames.slice(0, 4)
      .forEach(frame => socket.receive(frameData(frame)));
    [3, 4].forEach(mid =>
      socket.receive(
        JSON.stringify({
          type: 'chat',
          id: 1,
          mid,
          ts: mid,
          name: 'Anonymous',
          color: '',
          message: `${mid}`,
        }),
      ),
    );
    socket.receive('{"type":"ready"}');
    await connected;

    const line = states.at(-1)!.chat!.find(({ text }) => text === '3')!;

    hub.unsayAll(line.sender);

    expect(JSON.parse(socket.sent.at(-1) as string)).toEqual({
      type: 'chat_delete',
      mid: 3,
      allFromIp: true,
    });
  });

  it('hears of the end of a puzzle from a room sent again', async () => {
    const hub = hubFor();
    const states: RoomSnapshot[] = [];

    hub.onState(state => states.push(state));

    const socket = await play(hub);

    socket.receive(
      JSON.stringify({
        type: 'room',
        room: { ...hub.replica.room, groups: hub.replica.groups(), endTime: 1_800_000_000_000 },
      }),
    );

    expect(states.at(-1)?.scoredAtUtc).toBe(new Date(1_800_000_000_000).toISOString());
  });

  it('tells a room sent to everybody from the answer to a refused move', async () => {
    const resynced = jest.fn();
    const hub = hubFor(undefined, [() => ({ resynced })]);
    const socket = await play(hub);
    const { text } = recording().frames.find(frame => frame.text?.startsWith('{"type":"room"'))!;
    const { room } = JSON.parse(text!) as { room: Record<string, unknown> };
    const facts = new TextEncoder().encode(JSON.stringify({ ...room, groups: [] }));
    const refusal = new Uint8Array(7 + facts.length);

    refusal[0] = 0x70;
    new DataView(refusal.buffer).setUint32(1, facts.length, true);
    refusal.set(facts, 5);
    resynced.mockClear();

    socket.receive(text!);
    expect(resynced.mock.lastCall?.[2]).toBe(true);

    socket.receive(refusal.buffer);
    expect(resynced).toHaveBeenCalledTimes(2);
    expect(resynced.mock.lastCall?.[2]).toBe(false);
  });

  it('takes a resync in place of the board it shows', async () => {
    const hub = hubFor();
    const states: RoomSnapshot[] = [];

    hub.onState(state => states.push(state));

    const socket = await play(hub);
    const meta = new TextEncoder().encode(JSON.stringify({ ...hub.replica.room!, groups: [] }));
    const frame = new DataView(new ArrayBuffer(5 + meta.length + 2 + 16 + 2 + 4));

    frame.setUint8(0, 0x70);
    frame.setUint32(1, meta.length, true);
    new Uint8Array(frame.buffer).set(meta, 5);

    let at = 5 + meta.length;

    frame.setUint16(at, 1, true);
    at += 2;
    frame.setUint16(at, 9, true);
    frame.setUint16(at + 2, 0b100, true);
    frame.setFloat32(at + 4, 500, true);
    frame.setFloat32(at + 8, 600, true);
    frame.setUint16(at + 12, 1, true);
    frame.setUint16(at + 14, 2, true);
    [3, 0, 1].forEach((value, index) => frame.setUint16(at + 16 + index * 2, value, true));

    socket.receive(frame.buffer);

    expect(states.at(-1)!.isDelta).toBe(true);
    expect(states.at(-1)!.events.map(event => event.pieceId)).toEqual(['p-0-0', 'p-0-1']);
    expect(states.at(-1)!.locks).toEqual(['p-0-0', 'p-0-1']);
    expect(hub.replica.group(3)).toMatchObject({ id: 9, x: 500, y: 600 });

    const chat: ChatLine[] = [];

    hub.onChat(line => chat.push(line));
    socket.receive(
      JSON.stringify({ type: 'chat', id: 2, name: 'k-actor', message: 'after it', ts: Date.now(), mid: 900 }),
    );

    expect(chat.map(line => line.text)).toEqual(['after it']);
  });

  it("keeps everyone's points through a whole room in mid-play and a rejoin, and drops them in another room", async () => {
    const hub = hubFor();
    const states: RoomSnapshot[] = [];
    const points = () =>
      Object.fromEntries((states.at(-1)!.scores ?? []).map(({ playerId, points }) => [playerId, points]));
    const placed: PiecePlacement[] = [{ pieceId: 'p-0-0', x: 0, y: 0 }];

    hub.onState(state => states.push(state));

    const socket = await play(hub);
    const room = JSON.stringify({
      type: 'room',
      room: { ...hub.replica.room, groups: hub.replica.groups() },
    });

    hub.tell('onScores', { scores: [{ playerId: 'r2', points: 4 }] });
    hub.tell('onDrops', placed, 'r2', 100, 1);
    hub.tell('onDrops', placed, hub.clientId, 101, 2);
    hub.tell('onDrops', placed, hub.clientId, 102, 0);
    socket.receive(room);

    expect(states.at(-1)!.isDelta).toBe(true);
    expect(points()).toEqual({ r2: 5, r1: 2 });

    hub.rejoin();
    sockets[1].onopen?.();
    sockets[1].receive(JSON.stringify({ type: 'me', id: 7 }));
    sockets[1].receive(room);

    expect(points()).toEqual({ r2: 5, r7: 2 });
    sockets[1].receive('{"type":"ready"}');

    void hub.startConnection('another').catch(() => undefined);
    sockets[2].receive(JSON.stringify({ type: 'me', id: 3 }));
    sockets[2].receive(room);

    expect(points()).toEqual({});
    sockets[2].receive('{"type":"ready"}');
    hub.stopConnection();
  });

  it('asks for the ranking of a room that was solved before it was opened', async () => {
    const hub = hubFor();

    await play(hub);
    hub.rejoin();
    sockets[1].onopen?.();
    sockets[1].receive(JSON.stringify({ type: 'me', id: 7 }));
    sockets[1].receive(
      JSON.stringify({
        type: 'room',
        room: { ...hub.replica.room, groups: hub.replica.groups(), scores: true, endTime: 5 },
      }),
    );
    sockets[1].receive('{"type":"ready"}');
    await new Promise(resolve => setTimeout(resolve, 5));

    expect(sockets[1].sent.filter(sent => String(sent).includes('/endstats'))).toHaveLength(1);
  });

  it('tells the families whether a State goes over the board on screen', async () => {
    const asked: boolean[] = [];
    const hub = hubFor(undefined, [
      boardFamily,
      () => ({
        state: isDelta => {
          asked.push(isDelta);

          return {};
        },
      }),
    ]);
    const socket = await play(hub);
    const room = JSON.stringify({
      type: 'room',
      room: { ...hub.replica.room, groups: hub.replica.groups() },
    });

    socket.receive(room);
    hub.rejoin();
    sockets[1].receive(room);

    expect(asked).toEqual([false, true, false]);
    sockets[1].receive('{"type":"ready"}');
    hub.stopConnection();
  });

  it('has the families settle before a message changes the room', async () => {
    const boards: number[] = [];
    const hub = hubFor(undefined, [
      boardFamily,
      desk => ({ settle: () => void boards.push(desk.replica.room?.boardWidth ?? 0) }),
    ]);
    const socket = await play(hub);
    const { room } = hub.replica;
    const wider = room!.boardWidth + 100;

    boards.length = 0;
    socket.receive(
      JSON.stringify({ type: 'room', room: { ...room, boardWidth: wider, groups: hub.replica.groups() } }),
    );

    expect(boards).toEqual([wider - 100]);
    expect(hub.replica.room!.boardWidth).toBe(wider);
  });

  it('joins again when a frame names a group it does not know', async () => {
    const hub = hubFor();
    const socket = await play(hub);
    const move = new DataView(new ArrayBuffer(13));

    move.setUint8(0, 0x03);
    move.setUint16(1, 2, true);
    move.setUint16(3, 999, true);
    socket.receive(move.buffer);

    expect(socket.closed).toBe(true);
    expect(sockets).toHaveLength(2);
    sockets[1].onclose?.({ code: 1006 });
  });

  it('tells the facade when an open room closes', async () => {
    const hub = hubFor();
    const reasons: (string | undefined)[] = [];

    hub.onClosed(reason => reasons.push(reason));

    const socket = await play(hub);

    socket.onclose?.({ code: 1006 });

    expect(reasons).toEqual(['reaggie 1006']);
  });

  it('takes a line that went silent for a lost one, and not a slow one', async () => {
    jest.useFakeTimers();

    try {
      const hub = hubFor();
      const reasons: (string | undefined)[] = [];

      hub.onClosed(reason => reasons.push(reason));

      const socket = await play(hub);

      for (let beats = 0; beats < 6; beats++) {
        jest.advanceTimersByTime(9000);
        socket.receive(new Uint8Array([0x0b]).buffer);
      }

      expect(reasons).toEqual([]);

      jest.advanceTimersByTime(20_000);

      expect(reasons).toEqual(['reaggie silent']);
      expect(socket.closed).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  });

  it("has the room's board cut and pictured as its server does, also while the line is away, until the player leaves", async () => {
    const hub = hubFor();
    let state: RoomSnapshot | undefined;

    hub.onState(snapshot => (state = snapshot));

    await play(hub);

    const puzzles = state?.puzzles ?? [];
    const picture = puzzles[0]?.picture ?? '';
    const board = cutBoard({ roomId: 'mxv1cp', puzzles, cutSeed: 1 });
    const piece = board.pieces[7];

    expect(picture).toMatch(/^http:\/\/localhost:5080\/assets\/pictures\/[\w/]+\.jpeg$/);
    expect(pictureUrl(picture)).toBe(picture);
    expect(board.cuts[0]).toBe(hub.replica.cuts[0]);
    expect(piece.outline.segments).toEqual(
      pieceOutline(hub.replica.cuts[0] as Cut, piece.row, piece.col, piece.w, piece.h).segments,
    );
    expect(cutBoard({ roomId: 'another', puzzles, cutSeed: 1 }).cuts[0]).not.toBe(hub.replica.cuts[0]);

    hub.stopConnection();

    expect(cutBoard({ roomId: 'mxv1cp', puzzles, cutSeed: 1 }).cuts[0]).toBe(hub.replica.cuts[0]);
    expect(pictureUrl(picture)).toBe(picture);

    hub.stopConnection(true);

    expect(cutBoard({ roomId: 'mxv1cp', puzzles, cutSeed: 1 }).cuts[0]).not.toBe(hub.replica.cuts[0]);
    expect(pictureUrl(picture)).not.toBe(picture);
  });

  it.each([
    ['leaves', (hub: ReturnType<typeof hubFor>) => hub.stopConnection(true)],
    [
      'goes to another room',
      (hub: ReturnType<typeof hubFor>) => void hub.startConnection('abc123').catch(() => undefined),
    ],
  ])('sends what still waits before the line closes when the player %s', async (_, goes) => {
    const hub = hubFor();
    const socket = await play(hub);
    const wasClosed: boolean[] = [];

    Object.assign(hub['_families'][0], { leaving: () => wasClosed.push(socket.closed) });
    goes(hub);

    expect(wasClosed).toEqual([false]);
    expect(socket.closed).toBe(true);
    hub.stopConnection(true);
  });

  it('opens nothing for an ordinary room in the facade, and joins with the player it was told of', async () => {
    const hub = hubFor();
    const room = new ConnectionService(
      new FakeHub('sse') as never,
      new FakeHub('signalr') as never,
      new FakeHub('local') as never,
    );

    room.take(hub);

    room.setProfile({ name: 'Ann', color: '#46baff' });
    await room.connect('r');

    expect(room.transport()).toBe('sse');
    expect(sockets).toEqual([]);

    const connected = room.connect('mxv1cp', ['outside']);
    const frames = recording().frames;

    sockets[0].onopen?.();

    for (const frame of frames.slice(0, 5)) sockets[0].receive(frameData(frame));

    await connected;

    expect(room.transport()).toBe('outside');
    expect(JSON.parse(sockets[0].sent[0] as string)).toMatchObject({
      name: 'Ann',
      color: '#46baff',
      room: 'mxv1cp',
    });

    await room.disconnect();

    expect(sockets[0].closed).toBe(true);
  });

  it('joins again at once the first time, and after growing pauses when that does not help', async () => {
    const hub = hubFor();

    await play(hub);
    jest.useFakeTimers();

    try {
      hub.rejoin();

      expect(sockets).toHaveLength(2);

      for (const [wait, opened] of [
        [1000, 3],
        [2000, 4],
        [4000, 5],
      ]) {
        hub.rejoin();
        hub.rejoin();
        jest.advanceTimersByTime(wait - 10);

        expect(sockets).toHaveLength(opened - 1);

        jest.advanceTimersByTime(20);

        expect(sockets).toHaveLength(opened);
      }

      jest.advanceTimersByTime(200_000);
      hub.rejoin();

      expect(sockets).toHaveLength(6);
    } finally {
      hub.stopConnection();
      jest.useRealTimers();
    }
  });

  it('waits for a room that their server still has to start, and not for a line that never opens', async () => {
    jest.useFakeTimers();

    try {
      const hub = hubFor();
      const told: string[] = [];
      const note = (room: string) => () => told.push(`${room} ${hub.refusal()}`);

      hub.startConnection('mxv1cp').catch(note('starting'));
      sockets[0].onopen?.();
      await jest.advanceTimersByTimeAsync(25_000);

      expect(told).toEqual([]);

      await jest.advanceTimersByTimeAsync(5_000);

      expect(told).toEqual(['starting silent']);

      hub.startConnection('mxv1cp').catch(note('closed line'));
      await jest.advanceTimersByTimeAsync(8_000);

      expect(told).toEqual(['starting silent', 'closed line silent']);
    } finally {
      jest.useRealTimers();
    }
  });

  it('opens nothing more once their site refused', async () => {
    const hub = hubFor();
    const joined = hub.startConnection('mxv1cp');

    sockets[0].onclose?.({ code: 4403, reason: '403', wasClean: true });

    await expect(joined).rejects.toThrow();
    await expect(hub.startConnection('mxv1cp')).rejects.toThrow();

    expect(hub.refusal()).toBe('refused');
    expect(sockets).toHaveLength(1);
  });

  it('keeps the reason their server gave with a close that bans nobody', async () => {
    const hub = hubFor();
    const told: string[] = [];

    hub.onKicked(() => told.push('shut'));
    hub.onClosed(() => told.push('closed'));

    const socket = await play(hub);

    socket.onclose?.({ code: 4003, reason: 'Room is pending verification', wasClean: true });

    expect(told).toEqual(['closed']);
    expect(hub.said()).toBe('Room is pending verification');

    const again = hub.startConnection('mxv1cp');

    for (const frame of recording().frames.slice(0, 5)) sockets[1].receive(frameData(frame));

    await again;
    sockets[1].onclose?.({ code: 1013, reason: 'Client cannot keep up', wasClean: true });

    expect(told).toEqual(['closed', 'closed']);
  });

  it('says no more at once than their server takes from a person, and the rest a little later', async () => {
    const hub = hubFor();
    const socket = await play(hub);
    const said = () =>
      socket.sent.flatMap(data => {
        const text = typeof data === 'string' ? (JSON.parse(data) as Record<string, unknown>) : {};

        return text['type'] === 'chat' ? [text['message']] : [];
      });

    jest.useFakeTimers({ now: Date.now() });

    try {
      const lines = Array.from({ length: 6 }, (_, at) => `line ${at}`);

      for (const line of lines) hub.chat(line);

      expect(said()).toEqual(lines.slice(0, 3));

      jest.advanceTimersByTime(2000);

      expect(said().length).toBeLessThanOrEqual(5);

      jest.advanceTimersByTime(4000);

      expect(said()).toEqual(lines);
    } finally {
      jest.useRealTimers();
    }
  });

  it('tells a room of another name or color, not of the one it joined with', async () => {
    const hub = hubFor();

    hub.profile('Juno', '#ff5bb6');

    const socket = await play(hub);
    const before = socket.sent.length;

    hub.profile('Juno', '#ff5bb6');

    expect(socket.sent).toHaveLength(before);

    hub.profile('Vesper', '#ff5bb6');

    expect(JSON.parse(socket.sent[before] as string)).toEqual({
      type: 'user',
      name: 'Vesper',
      color: '#ff5bb6',
    });
  });

  it("follows the song a player asked for until the server's answer, whatever else it says", async () => {
    const hub = hubFor();
    const answers: string[] = [];
    const fetched: (number | undefined)[] = [];
    const socket = await play(hub);
    const say = (message: string) =>
      socket.receive(JSON.stringify({ type: 'chat', name: 'System', id: 65535, message }));

    hub.onJukeboxRefused(reason => answers.push(reason));
    hub.onJukebox(jukebox => fetched.push(jukebox.fetched));
    hub.queue('abcdefghijk', 'request');

    expect(JSON.parse(socket.sent.at(-1) as string)).toMatchObject({
      message: expect.stringMatching(/^\/pladd \d+ https:\/\/www\.youtube\.com\/watch\?v=abcdefghijk$/),
    });

    socket.receive('{"type":"proc","id":7,"code":"<progress max=100 value=\\"60\\"></progress>"}');
    say('Somebody has joined');

    expect(answers).toEqual([]);

    socket.receive(
      JSON.stringify({ type: 'chat', name: 'System', id: 3, message: 'Video too long', mid: 90, ts: 5 }),
    );

    expect(answers).toEqual([]);

    say('Video too long\n');
    say('Video too long\n');
    socket.receive('{"type":"remproc","id":7}');

    expect(answers).toEqual(['tooLong']);
    expect(fetched).toEqual([60, undefined]);
  });
});
