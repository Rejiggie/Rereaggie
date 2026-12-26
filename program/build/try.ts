import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { setTimeout as pause } from 'node:timers/promises';

const startMs = 30_000;

export async function tried(program: string): Promise<void> {
  const [port, nobody] = [await freePort(), await freePort()];
  const running = spawn(
    program,
    ['--no-window', '--port', String(port), '--server', `http://localhost:${nobody}`],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  const over = once(running, 'exit');
  let said = '';

  running.stdout.on('data', part => (said += part));
  running.stderr.on('data', part => (said += part));

  try {
    const began = performance.now();
    const index = await pageAt(port, () => running.exitCode === null && performance.now() - began < startMs);

    if (!index) throw new Error(`The program doesn't answer. It said: ${said || 'nothing'}`);

    const [, script] = /<script src="([^"]+)" type="module"/.exec(index) ?? [];
    const code = await fetch(`http://localhost:${port}/rereaggie/${script}`);

    if (!script || !code.ok) throw new Error('The page in the program is not whole.');

    console.log(`It starts: the page came after ${((performance.now() - began) / 1000).toFixed(1)} s.`);
  } finally {
    running.kill();
    await over;
  }
}

async function pageAt(port: number, mayWait: () => boolean): Promise<string | undefined> {
  while (mayWait()) {
    const answer = await fetch(`http://localhost:${port}/rereaggie/`).catch(() => undefined);

    if (answer?.ok) return answer.text();
    await pause(50);
  }

  return undefined;
}

async function freePort(): Promise<number> {
  const server = createServer().listen(0, '127.0.0.1');

  await once(server, 'listening');

  const { port } = server.address() as AddressInfo;

  server.close();
  await once(server, 'close');

  return port;
}
