import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { hostsAt } from './address.ts';
import { mayConnect } from './guard.ts';
import { inPageScript, lineAddress } from './in-page.ts';
import type { OpenPages } from './open-pages.ts';
import { textsFor } from './texts.ts';

export async function showNotice(
  needed: string,
  pages: OpenPages,
): Promise<{ address: string; server: Server }> {
  const hosts = () => hostsAt((server.address() as AddressInfo).port);
  const server = createServer((request, response) => {
    if (!hosts().includes(request.headers.host ?? '')) return void response.writeHead(421).end();

    response
      .writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
      .end(noticePage(needed, request.headers['accept-language']));
  });

  server.on('upgrade', (request, socket) => {
    const origin = `http://${hosts()[0]}`;

    socket.on('error', () => socket.destroy());

    if (request.url === lineAddress && mayConnect(request.headers, { origin, isOpenToTools: false }))
      pages.add(request, socket);
    else socket.destroy();
  });
  await new Promise<void>((done, failed) => {
    server.once('error', failed);
    server.listen(0, '127.0.0.1', done);
  });

  return { address: `http://${hosts()[0]}/`, server };
}

export function noticePage(needed: string, wanted?: string): string {
  const { language, title, taken, remedy } = textsFor(wanted);

  return `<!doctype html>
<html lang="${language}">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Re:reaggie</title>
<style>
  html { color-scheme: dark; background: #09090b; color: #e4e4e7; font: 1rem/1.5 system-ui, sans-serif }
  main { max-width: 32rem; margin: 20vh auto 0; padding: 0 1.5rem }
  h1 { font-size: 1.5rem }
</style>
<main role="status">
  <h1>${title}</h1>
  <p>${taken.replace('{address}', needed)}</p>
  <p>${remedy}</p>
</main>
<script>${inPageScript({})}</script>
</html>`;
}
