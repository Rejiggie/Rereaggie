import {
  Agent as PlainAgent,
  request as askPlainly,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import { Agent as SafeAgent, request as askSafely } from 'node:https';
import { connect as connectPlainly, isIP, type Socket } from 'node:net';
import { networkInterfaces } from 'node:os';
import { connect as connectSafely } from 'node:tls';
import type { Duplex } from 'node:stream';
import { isOnThisComputer } from './address.ts';
import { closeFrame, greeting } from './frames.ts';
import { toPage, toServer } from './headers.ts';

/** The page knows this code: the server itself refused, with the status as the reason. */
const refusedClose = 4403;
const longestHead = 65_536;
const connectMs = 10_000;
const directMs = 3_000;
const refusals = [401, 403, 429, 451];
const probeMs = 10_000;
const lookMs = 5_000;
const asleepMs = 30_000;

export interface ServerPlace {
  url: URL;
  isLocal?: boolean;
  at?: { host: string; port: number };
  direct?: Pick<ServerPlace, 'url' | 'at'>;
}

interface Way {
  url: URL;
  at: { host: string; port: number };
}

export class ServerLine {
  readonly url: URL;
  readonly isLocal: boolean;
  private readonly _isSafe: boolean;
  private readonly _at: { host: string; port: number };
  private readonly _direct: Way | undefined;
  private _isDirectShut = false;
  private readonly _rooms = new Set<Socket>();
  private _agent: PlainAgent | SafeAgent;
  private _lookedAt = Date.now();

  constructor({ url, isLocal = isOnThisComputer(url), at, direct }: ServerPlace) {
    this.url = url;
    this.isLocal = isLocal;
    this._isSafe = url.protocol === 'https:';
    this._at = at ?? lineEndOf(url);
    this._direct = direct && { url: direct.url, at: direct.at ?? lineEndOf(direct.url) };
    this._agent = this.newAgent();
    setInterval(() => this.look(), lookMs).unref();
  }

  /** Without an answer it hangs up, as the server itself would: the page then says that it can't reach it. */
  pass(request: IncomingMessage, response: ServerResponse, isAgain = false) {
    const ask = this._isSafe ? askSafely : askPlainly;
    const onward = ask({
      ...this._at,
      agent: this._agent,
      method: request.method,
      path: request.url,
      headers: toServer(request.headers, this.url, this.isLocal),
    });
    const mayAskAgain = !isAgain && ['GET', 'HEAD'].includes(request.method ?? '');

    onward.on('socket', socket => endUnlessConnected(socket, this._isSafe));
    onward.on('response', answer => {
      response.writeHead(answer.statusCode ?? 502, toPage(answer.headers, this.isLocal));
      response.flushHeaders();
      answer.pipe(response);
      answer.on('error', () => response.destroy());
    });
    onward.on('error', () => {
      if (onward.reusedSocket && mayAskAgain && !response.headersSent && !response.destroyed)
        this.pass(request, response, true);
      else response.destroy();
    });
    response.on('close', () => onward.destroy());
    if (isAgain) onward.end();
    else request.pipe(onward);
  }

  connect(request: IncomingMessage, socket: Duplex, head: Buffer) {
    this.enter(request, socket, head, this._isDirectShut ? undefined : this._direct);
  }

  private enter(request: IncomingMessage, socket: Duplex, head: Buffer, direct?: Way) {
    const way = direct ?? { url: this.url, at: this._at };
    const through = this.dial(way);
    const wait = direct && setTimeout(() => through.destroy(), directMs);

    this._rooms.add(through);
    through.setNoDelay(true);
    through.setKeepAlive(true, probeMs);
    through.write(
      headOf(`${request.method} ${request.url} HTTP/1.1`, this.asked(request, way.url)),
      'latin1',
    );
    through.write(head);

    let answer = Buffer.alloc(0);
    let isAnswered = false;
    const listen = (part: Buffer) => {
      answer = Buffer.concat([answer, part]);

      const end = answer.indexOf('\r\n\r\n');

      if (end < 0 && answer.length < longestHead) return;

      clearTimeout(wait);
      through.off('data', listen);

      const [first = '', ...lines] = answer.toString('latin1', 0, Math.max(end, 0)).split('\r\n');
      const status = Number(/^HTTP\/1\.1 (\d{3})/.exec(first)?.[1]);

      isAnswered = !direct || status === 101 || refusals.includes(status);

      if (status !== 101) {
        through.destroy();

        if (!isAnswered) return;

        socket.write(greeting(request));
        socket.end(closeFrame(refusedClose, String(status || 502)));

        return;
      }

      const kept = this.isLocal ? lines : lines.filter(line => !/^(set-cookie|alt-svc):/i.test(line));

      socket.write([first, ...kept, '\r\n'].join('\r\n'), 'latin1');
      socket.write(answer.subarray(end + 4));
      socket.pipe(through).pipe(socket);
    };

    through.on('data', listen);
    through.on('error', () => through.destroy());
    through.on('close', () => {
      clearTimeout(wait);

      const isDropped = !this._rooms.delete(through);

      if (direct && !isAnswered && !isDropped && !socket.destroyed) {
        this._isDirectShut = true;

        return this.enter(request, socket, head);
      }

      if (!socket.writableEnded) socket.destroy();
    });
    socket.on('close', () => through.destroy());
  }

  /** A connection that belongs to another network, or to before the computer slept, never says that it is dead. */
  drop() {
    this._agent.destroy();
    this._agent = this.newAgent();
    this._isDirectShut = false;
    for (const room of this._rooms) room.destroy();
    this._rooms.clear();
  }

  private look() {
    const here = new Set(
      Object.values(networkInterfaces()).flatMap(addresses => addresses?.map(({ address }) => address) ?? []),
    );
    const now = Date.now();
    const hasSlept = now - this._lookedAt > asleepMs;
    const hasMoved = [...this._rooms].some(({ localAddress }) => localAddress && !here.has(localAddress));

    this._lookedAt = now;
    if (hasSlept || hasMoved) this.drop();
  }

  private asked({ headers }: IncomingMessage, url: URL) {
    return { ...toServer(headers, url, this.isLocal), connection: 'Upgrade' };
  }

  private dial({ url, at }: Way): Socket {
    const isSafe = url.protocol === 'https:';
    const socket = isSafe
      ? connectSafely({ ...at, ...nameOf(url), ALPNProtocols: ['http/1.1'] })
      : connectPlainly(at);

    endUnlessConnected(socket, isSafe);

    return socket;
  }

  private newAgent(): PlainAgent | SafeAgent {
    return this._isSafe
      ? new SafeAgent({ keepAlive: true, ...nameOf(this.url) })
      : new PlainAgent({ keepAlive: true });
  }
}

function lineEndOf({ hostname, port, protocol }: URL): Way['at'] {
  return {
    host: hostname.replace(/^\[|\]$/g, ''),
    port: Number(port) || (protocol === 'https:' ? 443 : 80),
  };
}

function nameOf({ hostname }: URL): { servername: string } {
  return { servername: isIP(hostname) ? '' : hostname };
}

function endUnlessConnected(socket: Socket, isSafe: boolean) {
  if (!socket.connecting) return;

  const timer = setTimeout(() => socket.destroy(new Error('no answer')), connectMs);

  socket.once(isSafe ? 'secureConnect' : 'connect', () => clearTimeout(timer));
  socket.once('close', () => clearTimeout(timer));
}

function headOf(first: string, headers: Record<string, unknown>): string {
  return [first, ...Object.entries(headers).map(([name, value]) => `${name}: ${value}`), '\r\n'].join('\r\n');
}
