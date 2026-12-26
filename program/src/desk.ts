import { request as ask, type IncomingMessage, type ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';
import { inPageScript, lineAddress, openAddress, openingHeader, shownAddress, sign } from './in-page.ts';
import type { Links } from './links.ts';
import type { OpenPages } from './open-pages.ts';
import { withoutManifest } from './page-files.ts';
import { newerIn } from './texts.ts';

export interface Running {
  name: 'rereaggie';
  version: string;
  server: string;
}

const helloAddress = '/__program/hello';
const leaveAddress = '/__program/leave';
const scriptAddress = '/__program/page.js';

export class Desk {
  private readonly _running: Running;
  private readonly _pages: OpenPages;
  private readonly _onLeave: () => void;

  private readonly _links: Links;

  constructor(running: Omit<Running, 'name'>, pages: OpenPages, onLeave: () => void, links: Links) {
    this._running = { name: 'rereaggie', ...running };
    this._pages = pages;
    this._onLeave = onLeave;
    this._links = links;
  }

  answers(request: IncomingMessage, response: ServerResponse, path: string): boolean {
    const { headers, method } = request;

    if (!path.startsWith('/__program/')) return false;

    const isOpening = path === openAddress || path === shownAddress;
    const from = isOpening ? `http://${headers.host}` : undefined;

    if (path === scriptAddress)
      response
        .writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache' })
        .end(inPageScript(newerIn));
    else if (!headers[sign] || headers.origin !== from) response.writeHead(403).end();
    else if (path === helloAddress) {
      this._pages.expect();
      response.end(JSON.stringify(this._running));
    } else if (path === leaveAddress && method === 'POST') response.once('close', this._onLeave).end();
    else if (isOpening && method === 'POST') this.pass(request, response, path);
    else response.writeHead(404).end();

    return true;
  }

  connects(request: IncomingMessage, socket: Duplex, path: string): boolean {
    if (path !== lineAddress) return false;

    this._pages.add(request, socket);

    return true;
  }

  dress(index: Buffer): Buffer {
    this._pages.ask();

    const site = `<meta name="reaggie-site" content="${this._running.server}">`;
    const script = `<script defer src="${scriptAddress}"></script>`;

    return Buffer.from(withoutManifest(index.toString('utf8')).replace('</head>', `${site}${script}</head>`));
  }

  private pass(request: IncomingMessage, response: ServerResponse, path: string) {
    const as = request.headers[openingHeader];
    let text = '';

    request.setEncoding('utf8');
    request.on('data', (part: string) => {
      text += part;
      if (text.length > 10_000) request.destroy();
    });
    request.on('error', () => response.destroy());
    request.on('end', () => {
      const done =
        path === shownAddress
          ? this._links.show(text, as)
          : this._links.follow(text, as === 'tab' ? 'tab' : 'window');

      void done.then(status => response.writeHead(status).end());
    });
  }
}

export async function runningAt(port: number): Promise<Running | undefined> {
  try {
    const said = JSON.parse(await askAt(port, 'GET', helloAddress)) as Running;

    return said.name === 'rereaggie' ? said : undefined;
  } catch {
    return undefined;
  }
}

export async function askToLeave(port: number): Promise<void> {
  await askAt(port, 'POST', leaveAddress).catch(() => undefined);
}

function askAt(port: number, method: string, path: string): Promise<string> {
  return new Promise((done, failed) => {
    const asked = ask(
      {
        host: '127.0.0.1',
        port,
        method,
        path,
        agent: false,
        headers: { host: `localhost:${port}`, [sign]: '1' },
        signal: AbortSignal.timeout(3_000),
      },
      answer => {
        let text = '';

        answer.setEncoding('utf8');
        answer.on('data', (part: string) => {
          text += part;
          if (text.length > 10_000) asked.destroy();
        });
        answer.on('end', () => done(text));
        answer.on('error', failed);
      },
    );

    asked.on('error', failed);
    asked.end();
  });
}
