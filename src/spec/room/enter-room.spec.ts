import '@angular/compiler';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Injector, runInInjectionContext, ɵINJECTOR_SCOPE } from '@angular/core';
import { ConnectionService } from 'rejiggie-client/tabletop/transport/connection.svc';
import { reaggieOrigin } from '../../app/origin';
import { enterRoom } from '../../app/room/enter-room';
import { ReaggieHubService, reaggieSocket } from '../../app/transport/transport-reaggie.svc';
import { FakeHub } from '../fake-hub';

interface Recording {
  frames: { text?: string; binary?: string }[];
}

const recording = JSON.parse(
  readFileSync(join(__dirname, '../fixtures/recorded-room.json'), 'utf8'),
) as Recording;

class FakeSocket {
  binaryType = 'blob';
  readonly sent: (string | ArrayBuffer)[] = [];
  closed = false;
  onopen?: () => void;
  onmessage?: (event: { data: string | ArrayBuffer }) => void;
  onclose?: (event: { code: number; reason?: string }) => void;
  onerror?: () => void;

  send(data: string | ArrayBuffer) {
    this.sent.push(data);
  }

  close() {
    this.closed = true;
  }

  answer() {
    this.onopen?.();

    for (const { text, binary } of recording.frames.slice(0, 5)) {
      this.onmessage?.({ data: text ?? new Uint8Array(Buffer.from(binary ?? '', 'base64')).buffer });
    }
  }
}

describe('enterRoom', () => {
  let sockets: FakeSocket[];
  let hub: ReaggieHubService;
  let room: ConnectionService;
  let left: AbortController;
  let tries: number[];
  let isOver: boolean;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(Math, 'random').mockReturnValue(1);
    global['requestAnimationFrame'] = () => 0;
    sockets = [];
    tries = [];
    isOver = false;
    left = new AbortController();

    const injector = Injector.create({
      providers: [
        { provide: ɵINJECTOR_SCOPE, useValue: 'root' },
        { provide: reaggieOrigin, useValue: 'http://localhost:5080' },
        {
          provide: reaggieSocket,
          useValue: () => {
            const socket = new FakeSocket();

            sockets.push(socket);

            return socket as unknown as WebSocket;
          },
        },
      ],
    });

    hub = runInInjectionContext(injector, () => new ReaggieHubService());
    room = new ConnectionService(
      new FakeHub('sse') as never,
      new FakeHub('signalr') as never,
      new FakeHub('local') as never,
    );
    room.take(hub);
  });

  afterEach(async () => {
    left.abort();
    await room.disconnect();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  const enter = () => {
    void enterRoom(room, hub, 'mxv1cp', left.signal, count => tries.push(count)).then(() => (isOver = true));
  };

  const wait = (milliseconds: number) => jest.advanceTimersByTimeAsync(milliseconds);

  it('opens at the third try, after a silent socket and an unreachable server', async () => {
    room.setProfile({ name: 'Juno', color: '#46baff' });
    enter();
    await wait(8000);

    expect(tries).toEqual([1]);
    expect(sockets[0].closed).toBe(true);

    await wait(1000);
    sockets[1].onerror?.();
    await wait(0);

    expect(tries).toEqual([1, 2]);

    await wait(1000);
    sockets[2].answer();

    for (let beats = 0; beats < 30; beats++) {
      await wait(2000);
      sockets[2].onmessage?.({ data: new Uint8Array([0x0b]).buffer });
    }

    expect(sockets).toHaveLength(3);
    expect(isOver).toBe(true);
    expect(room.state()).toBe('connected');
    expect(sockets[2].sent.filter(data => typeof data === 'string')).toHaveLength(1);
    expect(JSON.parse(sockets[2].sent[0] as string)).toMatchObject({ name: 'Juno', room: 'mxv1cp' });
    expect(room.chat()).toEqual([]);
  });

  it('tries again after a close without words', async () => {
    enter();
    await wait(0);
    sockets[0].onclose?.({ code: 1006, reason: '' });
    await wait(1000);

    expect(sockets).toHaveLength(2);
  });

  it('tries again after their door closed before our first message arrived', async () => {
    enter();
    await wait(0);
    sockets[0].onclose?.({ code: 1008, reason: 'Initial frame timeout' });
    await wait(1000);

    expect(sockets).toHaveLength(2);
    expect(hub.said()).toBe('');
  });

  it('never has a second socket beside the first', async () => {
    enter();

    for (let passed = 0; passed < 120_000; passed += 500) {
      await wait(500);
      expect(sockets.filter(socket => !socket.closed).length).toBeLessThanOrEqual(1);
    }

    expect(sockets.length).toBeGreaterThan(5);
  });

  it.each([
    ['a close with words', 1008, 'Room is full'],
    ['a pending warning', 1008, 'Pending ban/warning'],
    ['a range ban', 1008, 'Range Ban'],
    ['no such room', 1000, 'No such room'],
    ['a ban', 4001, 'Banned'],
  ])('does not try again after %s', async (_, code, reason) => {
    enter();
    await wait(0);
    sockets[0].onclose?.({ code, reason });
    await wait(120_000);

    expect(sockets).toHaveLength(1);
    expect(tries).toEqual([]);
    expect(isOver).toBe(true);
  });

  it('stops when the page is left during a pause', async () => {
    enter();
    await wait(8000);
    left.abort();
    await wait(120_000);

    expect(sockets).toHaveLength(1);
    expect(isOver).toBe(true);
  });

  it('stops when the page is left during a try', async () => {
    enter();
    await wait(100);
    left.abort();
    await room.disconnect();
    await wait(120_000);

    expect(sockets).toHaveLength(1);
    expect(isOver).toBe(true);
  });
});
