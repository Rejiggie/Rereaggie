import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';
import { hostsAt } from './address.ts';
import { type Door, isVisit, mayAsk, mayConnect } from './guard.ts';
import { giveFile, type PageFiles } from './page-files.ts';
import type { ServerLine } from './server-line.ts';

export interface GatewayParts {
  port: number;
  folder: string;
  server: ServerLine;
  page: PageFiles | ServerLine;
  own?: {
    answers(request: IncomingMessage, response: ServerResponse, path: string): boolean;
    connects(request: IncomingMessage, socket: Duplex, path: string): boolean;
    dress(index: Buffer): Buffer;
  };
}

export class Gateway {
  readonly address: string;
  private readonly _parts: GatewayParts;
  private readonly _hosts: string[];
  private readonly _door: Door;
  private _listeners: Server[] = [];

  constructor(parts: GatewayParts) {
    const [host = ''] = hostsAt(parts.port);

    this._parts = parts;
    this._hosts = hostsAt(parts.port);
    this._door = { origin: `http://${host}`, isOpenToTools: parts.server.isLocal };
    this.address = this._door.origin + parts.folder;
  }

  /** Only this computer reaches it: it listens at the two addresses that localhost can mean, and at no other. */
  async listen(): Promise<void> {
    try {
      for (const host of ['127.0.0.1', '::1']) await this.listenAt(host);
    } catch (problem) {
      this.close();
      throw problem;
    }
  }

  close() {
    for (const listener of this._listeners) {
      listener.close();
      listener.closeAllConnections();
    }

    this._listeners = [];
  }

  private listenAt(host: string): Promise<void> {
    const listener = createServer((request, response) => void this.answer(request, response));

    listener.requestTimeout = 0;
    listener.on('upgrade', (request, socket, head) => this.connect(request, socket, head));

    return new Promise((done, failed) => {
      listener.once('error', (problem: NodeJS.ErrnoException) =>
        ['EADDRNOTAVAIL', 'EAFNOSUPPORT'].includes(problem.code ?? '') ? done() : failed(problem),
      );
      listener.listen(this._parts.port, host, () => {
        this._listeners.push(listener);
        done();
      });
    });
  }

  private async answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const { folder, server, page, own } = this._parts;
    const { headers, url = '/' } = request;
    const [localhost, ...others] = this._hosts;
    const path = pathOf(url);

    response.on('error', () => response.destroy());

    if (others.includes(headers.host ?? '') && isVisit(headers))
      return moveTo(response, `http://${localhost}${url}`);
    if (!this._hosts.includes(headers.host ?? '')) return refuse(response, 421);
    if (path === undefined) return refuse(response, 400);
    if (own?.answers(request, response, path)) return;
    if (`${path}/` === folder) return moveTo(response, folder);

    if (path.startsWith(folder)) {
      if (typeof page !== 'function') return page.pass(request, response);

      const name = path.slice(folder.length) || 'index.html';
      const body = await page(name);

      if (body)
        return giveFile(request, response, name, own && name === 'index.html' ? own.dress(body) : body);
      if (folder !== '/') return refuse(response, 404);
    }

    if (!server.isLocal && (path === '/' || isVisit(headers))) return moveTo(response, folder);
    if (path === '/favicon.ico' && !server.isLocal) return refuse(response, 404);
    if (!mayAsk(headers, this._door)) return refuse(response, 403);

    server.pass(request, response);
  }

  private connect(request: IncomingMessage, socket: Duplex, head: Buffer) {
    const { folder, server, page, own } = this._parts;
    const path = pathOf(request.url ?? '/');

    socket.on('error', () => socket.destroy());

    if (
      !path ||
      !this._hosts.includes(request.headers.host ?? '') ||
      !mayConnect(request.headers, this._door)
    )
      return void socket.destroy();
    if (own?.connects(request, socket, path)) return;

    const isOfPage = typeof page !== 'function' && path.startsWith(folder);

    (isOfPage ? page : server).connect(request, socket, head);
  }
}

function pathOf(url: string): string | undefined {
  if (!url.startsWith('/')) return undefined;

  try {
    return decodeURIComponent(url.split(/[?#]/, 1)[0] ?? '');
  } catch {
    return undefined;
  }
}

function refuse(response: ServerResponse, status: number) {
  response.writeHead(status).end();
}

function moveTo(response: ServerResponse, location: string) {
  response.writeHead(302, { location, 'cache-control': 'no-store' }).end();
}
