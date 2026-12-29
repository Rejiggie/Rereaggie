import { connect, createServer, type AddressInfo, type Server, type Socket } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';

export interface Place {
  host: string;
  port: number;
}

interface Pair {
  sockets: [near: Socket, far: Socket];
  isDead: boolean;
}

export class Line {
  private readonly _to: Place;
  private readonly _pairs = new Set<Pair>();
  private _server?: Server;
  private _isCut = false;
  private _isLosing = false;
  private _delay = 0;
  private _jitter = 0;
  private _flowing = Promise.withResolvers<void>();

  constructor(to: Place) {
    this._to = to;
    this._flowing.resolve();
  }

  async listen(): Promise<Place> {
    const server = createServer(near => this.join(near));

    this._server = server;
    await new Promise<void>(done => server.listen(0, '127.0.0.1', done));

    return { host: '127.0.0.1', port: (server.address() as AddressInfo).port };
  }

  cut() {
    this._isCut = true;
    this.break();
  }

  break() {
    for (const { sockets } of this._pairs) for (const socket of sockets) socket.resetAndDestroy();

    this._pairs.clear();
  }

  /** What the page sends for this long never arrives, and then the connection breaks. */
  async lose(ms: number) {
    this._isLosing = true;
    await sleep(ms);
    this.break();
    this._isLosing = false;
  }

  /** What is under way arrives only once the line is mended. */
  stall() {
    this._flowing = Promise.withResolvers<void>();
  }

  slow(delay: number, jitter: number) {
    this._delay = delay;
    this._jitter = jitter;
  }

  /** Open connections go silent without ever saying so, and new ones work, as on another network. */
  desert() {
    for (const pair of this._pairs) pair.isDead = true;
  }

  mend() {
    this._isCut = false;
    this._isLosing = false;
    this.slow(0, 0);
    this._flowing.resolve();
  }

  close() {
    this.break();
    this._server?.close();
  }

  private join(near: Socket) {
    if (this._isCut) {
      near.resetAndDestroy();

      return;
    }

    const far = connect(this._to);
    const pair: Pair = { sockets: [near, far], isDead: false };

    this._pairs.add(pair);
    this.carry(pair, near, far, true);
    this.carry(pair, far, near, false);
  }

  private carry(pair: Pair, from: Socket, to: Socket, isFromPage: boolean) {
    let last = Promise.resolve();
    const next = (step: () => void) => {
      const until = Date.now() + this._delay + Math.random() * this._jitter;

      last = last.then(async () => {
        if (until > Date.now()) await sleep(until - Date.now());

        await this._flowing.promise;
        if (!pair.isDead) step();
      });
    };

    from.setNoDelay(true);
    from.on('data', (part: Buffer) => {
      if (isFromPage && this._isLosing) return;

      next(() => to.writable && to.write(part));
    });
    from.on('end', () => next(() => to.end()));
    from.on('error', () => to.destroy());
    from.on('close', () => {
      this._pairs.delete(pair);
      next(() => to.destroy());
    });
  }
}
