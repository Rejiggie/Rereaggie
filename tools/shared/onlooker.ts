import { setTimeout as sleep } from 'node:timers/promises';
import { type Doing, type Lump, Told } from './told.ts';

type Dialer = new (url: string, options: { headers: Record<string, string> }) => WebSocket;

export class Onlooker {
  told = new Told();
  readonly doings: Doing[] = [];
  readonly markings: Doing[] = [];
  readonly chat = new Map<string, Set<number>>();
  readonly comings: { at: number; name: string; isHere: boolean }[] = [];
  private readonly _server: URL;
  private readonly _room: string;
  private readonly _name: string;
  private readonly _address: string;
  private _socket?: WebSocket;
  private _here = new Set<string>();

  constructor(server: URL, room: string, name: string, address: string) {
    this._server = server;
    this._room = room;
    this._name = name;
    this._address = address;
  }

  get lumps(): Lump[] {
    return this.told.lumps;
  }

  /** A room that just ended refuses once or twice before it starts again. */
  async enter(): Promise<void> {
    for (let attempt = 0; ; attempt++) {
      if (await this.dial()) return;
      if (attempt === 5) throw new Error(`the room ${this._room} did not answer`);

      await sleep(2000);
    }
  }

  leave() {
    this._socket?.close();
    this._socket = undefined;
  }

  send(message: string | Buffer) {
    this._socket?.send(message as string);
  }

  place(kind: 'pick' | 'move' | 'drop', spots: readonly Pick<Lump, 'id' | 'x' | 'y'>[]) {
    const message = Buffer.alloc(3 + spots.length * 10);

    message[0] = { pick: 1, move: 2, drop: 3 }[kind];
    message.writeUInt16LE(this.told.me, 1);

    spots.forEach(({ id, x, y }, at) => {
      message.writeUInt16LE(id, 3 + at * 10);
      message.writeFloatLE(x, 5 + at * 10);
      message.writeFloatLE(y, 9 + at * 10);
    });

    this.send(message);
  }

  join(kept: number, merged: number, { x, y }: { x: number; y: number }) {
    const message = Buffer.alloc(15);

    message[0] = 6;
    message.writeUInt16LE(this.told.me, 1);
    message.writeUInt16LE(kept, 3);
    message.writeUInt16LE(merged, 5);
    message.writeFloatLE(x, 7);
    message.writeFloatLE(y, 11);
    this.send(message);
  }

  private dial(): Promise<boolean> {
    const told = new Told();
    const url = new URL('/ws', this._server);

    url.protocol = url.protocol.replace('http', 'ws');

    const socket = new (WebSocket as unknown as Dialer)(url.href, {
      headers: { 'x-forwarded-for': this._address },
    });

    this.leave();
    this._socket = socket;
    this.told = told;
    told.onDoing = doing => this.doings.push(doing);
    told.onMarking = doing => this.markings.push(doing);
    socket.binaryType = 'arraybuffer';
    socket.onopen = () =>
      socket.send(
        JSON.stringify({
          type: 'user',
          name: this._name,
          color: '#8899aa',
          room: this._room,
          secret: '',
          token: '',
          ts: 0,
          bingoToken: '',
        }),
      );

    return new Promise(done => {
      const timer = setTimeout(() => end(false), 40_000);
      const end = (isIn: boolean) => {
        clearTimeout(timer);
        if (!isIn) socket.close();

        done(isIn);
      };

      socket.onmessage = ({ data }: MessageEvent<string | ArrayBuffer>) => {
        if (this.told !== told) return;

        const message = typeof data === 'string' ? data : Buffer.from(data);

        if (typeof message !== 'string' && message[0] === 0x0b) return this.beat();

        told.read(message);

        if (typeof message === 'string') this.note(told);
        if (told.isReady) end(true);
        if (told.isMissing) end(false);
      };
      socket.onclose = () => end(false);
      socket.onerror = () => end(false);
    });
  }

  private note(told: Told) {
    for (const [mid, text] of told.chat) {
      const mids = this.chat.get(text) ?? new Set();

      mids.add(mid);
      this.chat.set(text, mids);
    }

    const here = new Set(told.users.values());

    for (const name of here)
      if (!this._here.has(name)) this.comings.push({ at: Date.now(), name, isHere: true });
    for (const name of this._here)
      if (!here.has(name)) this.comings.push({ at: Date.now(), name, isHere: false });

    this._here = here;
  }

  private beat() {
    const answer = Buffer.alloc(11);

    answer[0] = 0x0b;
    answer.writeUInt16LE(this.told.me, 1);
    answer.writeDoubleLE(Date.now(), 3);
    this.send(answer);
  }
}

export async function seenAnew(server: URL, room: string, address: string): Promise<Lump[]> {
  const visitor = new Onlooker(server, room, 'Hazel', address);

  await visitor.enter();
  await sleep(200);
  visitor.leave();

  return visitor.lumps;
}
