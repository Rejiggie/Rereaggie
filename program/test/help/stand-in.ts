import { randomInt } from 'node:crypto';
import { createServer as createPlain, type IncomingHttpHeaders, type Server } from 'node:http';
import { createServer as createSafe } from 'node:https';
import type { AddressInfo, Socket } from 'node:net';
import { setDefaultCACertificates } from 'node:tls';
import { ServerLine } from '../../src/server-line.ts';
import { greeting, textFrame } from '../../src/frames.ts';
import { certificateFor } from './certificate.ts';

/** Nobody can have a name that ends like this, so nothing sent there by mistake arrives anywhere. */
const elsewhere = 'rooms.test';

export interface Seen {
  method: string;
  url: string;
  headers: IncomingHttpHeaders;
  body: string;
}

export interface StandIn {
  port: number;
  seen: Seen[];
  sockets: Set<Socket>;
  line: ServerLine;
  refusesWith: number;
  close(): Promise<void>;
}

export async function standIn({ isElsewhere = false, port = 0, name = elsewhere } = {}): Promise<StandIn> {
  const server: Server = isElsewhere ? createSafe(trustedCertificate(name)) : createPlain();
  const sockets = new Set<Socket>();
  const seen: Seen[] = [];

  server.on(isElsewhere ? 'secureConnection' : 'connection', (socket: Socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => socket.destroy());
  });
  server.on('request', (request, response) => {
    let body = '';

    request.setEncoding('latin1');
    request.on('data', (part: string) => (body += part));
    request.on('end', () => {
      seen.push({ method: request.method ?? '', url: request.url ?? '', headers: request.headers, body });

      if (request.url === '/never') return;

      response.writeHead(200, {
        'content-type': 'text/html',
        'set-cookie': ['theirs=1; Path=/', 'more=2'],
        'strict-transport-security': 'max-age=1',
        'alt-svc': 'h3=":443"',
        'content-security-policy': 'default-src *',
        'x-theirs': 'kept',
      });
      response.end(`<script>answer to ${request.method} ${request.url}</script>`);
    });
  });
  server.on('upgrade', (request, socket: Socket, head: Buffer) => {
    seen.push({ method: 'WS', url: request.url ?? '', headers: request.headers, body: '' });

    if (made.refusesWith) return void socket.end(`HTTP/1.1 ${made.refusesWith} No\r\n\r\n`);

    socket.write(
      greeting(request).replace('Upgrade: websocket', 'Upgrade: websocket\r\nSet-Cookie: theirs=1'),
    );
    socket.write(textFrame('welcome'));
    if (head.length) socket.write(head);
    socket.on('data', part =>
      part[0] === 0x88 ? socket.end() : socket.write(textFrame(`got ${part.length}`)),
    );
  });
  await new Promise<void>(done => server.listen(port, '127.0.0.1', done));

  const { port: taken } = server.address() as AddressInfo;
  const made: StandIn = {
    port: taken,
    seen,
    sockets,
    line: isElsewhere
      ? new ServerLine({ url: new URL(`https://${elsewhere}`), at: { host: '127.0.0.1', port: taken } })
      : new ServerLine({ url: new URL(`http://localhost:${taken}`) }),
    refusesWith: 0,
    close: () =>
      new Promise(done => {
        server.close(() => done());
        server.closeAllConnections();
        for (const socket of sockets) socket.destroy();
      }),
  };

  return made;
}

const certificates = new Map<string, { cert: string; key: string }>();

function trustedCertificate(name: string) {
  const certificate = certificates.get(name) ?? certificateFor(name);

  certificates.set(name, certificate);
  setDefaultCACertificates([...certificates.values()].map(({ cert }) => cert));

  return certificate;
}

/** Below the ports a system gives out: one of those can be free here and taken at ::1, where the program listens too. */
export async function freePort(): Promise<number> {
  for (;;) {
    const server = createPlain();
    const port = randomInt(20_000, 32_000);
    const isFree = await new Promise<boolean>(done => {
      server.once('error', () => done(false));
      server.listen(port, '127.0.0.1', () => done(true));
    });

    if (!isFree) continue;

    await new Promise(done => server.close(done));

    return port;
  }
}
