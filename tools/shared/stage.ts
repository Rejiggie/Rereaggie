import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pageFolder } from '../../program/src/address.ts';
import { Gateway } from '../../program/src/gateway.ts';
import { filesIn } from '../../program/src/page-files.ts';
import { ServerLine } from '../../program/src/server-line.ts';
import { Line } from './line.ts';

export interface Way {
  line: Line;
  ours: string;
  theirs: string;
  close(): void;
}

export async function wayTo(server: URL, folder: string): Promise<Way> {
  const page = resolve(join(import.meta.dirname, '../..'), folder);

  if (!existsSync(join(page, 'index.html'))) throw new Error(`no page in ${page}: build it first`);

  const line = lineTo(server);
  const port = await freePort();
  const gateway = new Gateway({
    port,
    folder: pageFolder,
    server: new ServerLine({ url: server, at: await line.listen() }),
    page: filesIn(page),
  });

  await gateway.listen();

  return {
    line,
    ours: gateway.address,
    theirs: new URL('/', gateway.address).href,
    close: () => {
      gateway.close();
      line.close();
    },
  };
}

export function lineTo(server: URL): Line {
  return new Line({ host: server.hostname.replace(/^\[|\]$/g, ''), port: Number(server.port) || 80 });
}

export function freePort(): Promise<number> {
  const server = createServer();

  return new Promise(done =>
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;

      server.close(() => done(port));
    }),
  );
}
