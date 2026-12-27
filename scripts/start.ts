import { type ChildProcess, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { parseArgs } from 'node:util';

const usage = `Shows Re:reaggie on this computer and builds it again at every change.

  pnpm start                      beside Reaggie at http://localhost:8080
  pnpm start --server <address>   beside another one, such as http://localhost:3000
  pnpm start --live               with the rooms of jiggie.fun

  --page <folder>    shows a page that is built already, such as dist/page
  --port <number>    where it is shown
  --folder <name>    the folder of the address the page is in
  --window           opens a window`;

const root = join(import.meta.dirname, '..');
const builder = { host: '127.0.0.1', port: 23546 };
const children: ChildProcess[] = [];

const { values: options } = parseArgs({
  // pnpm hands on a "--" that stands before the options.
  args: process.argv.slice(2).filter(word => word !== '--'),
  options: {
    server: { type: 'string', default: 'http://localhost:8080' },
    live: { type: 'boolean', default: false },
    page: { type: 'string' },
    port: { type: 'string' },
    folder: { type: 'string', default: 'rereaggie' },
    window: { type: 'boolean', default: false },
    help: { type: 'boolean', default: false },
  },
});

if (options.help) console.log(usage);
else await start();

async function start(): Promise<void> {
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => stop(0));

  const page = options.page ?? (await built());

  run('program/src/program.ts', [
    ...['--page', page],
    ...['--folder', options.folder],
    ...(options.live ? [] : ['--server', options.server]),
    ...(options.port ? ['--port', options.port] : []),
    ...(options.window ? ['--window'] : []),
  ]);
}

async function built(): Promise<string> {
  const address = `http://localhost:${builder.port}`;
  const folder = `/${options.folder}/`.replace(/\/+/g, '/');

  if (!existsSync(join(root, 'node_modules/@angular/cli/bin/ng.js'))) {
    console.error('The packages are missing: run "pnpm install" first.');
    stop(1);
  }

  if (await answers(address + folder)) {
    console.error(`Port ${builder.port} is taken: is another "pnpm start" running?`);
    stop(1);
  }

  await import('./art.ts');

  run('node_modules/@angular/cli/bin/ng.js', [
    'serve',
    ...['--host', builder.host],
    ...['--port', `${builder.port}`],
    ...['--serve-path', folder],
  ]);

  while (!(await answers(address + folder))) await pause(250);

  return address;
}

function run(script: string, given: string[]) {
  const child = spawn(process.execPath, [join(root, script), ...given], { cwd: root, stdio: 'inherit' });

  children.push(child);
  child.on('exit', code => stop(code ?? 1));
}

function stop(code: number): never {
  for (const child of children) child.kill();
  process.exit(code);
}

async function answers(address: string): Promise<boolean> {
  return fetch(address).then(
    () => true,
    () => false,
  );
}
