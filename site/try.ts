import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { developerPort, folderNamed, pageFolder, portNamed, serverAt } from '../program/src/address.ts';
import { Gateway } from '../program/src/gateway.ts';
import { filesIn } from '../program/src/page-files.ts';
import { ServerLine } from '../program/src/server-line.ts';

const usage = `Shows Re:reaggie beside Reaggie, on this computer only.

  node try.mjs http://localhost:8080

  --port <number>    another port than ${developerPort}
  --folder <name>    another folder than ${pageFolder}`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    port: { type: 'string', default: `${developerPort}` },
    folder: { type: 'string', default: pageFolder },
    help: { type: 'boolean', default: false },
  },
});
const url = serverAt(positionals[0] ?? '');
const port = portNamed(values.port);

if (values.help || !url || !port) {
  console.log(usage);
  process.exit(values.help ? 0 : 2);
}

const gateway = new Gateway({
  server: new ServerLine({ url }),
  page: filesIn(join(import.meta.dirname, 'rereaggie')),
  port,
  folder: folderNamed(values.folder),
});

try {
  await gateway.listen();
} catch {
  console.error(`Port ${port} is taken: give another with --port.`);
  process.exit(1);
}

console.log(`Re:reaggie: ${gateway.address}`);
console.log(`reaggie-frontend: ${new URL('/', gateway.address).href}`);
console.log('Ctrl+C stops it.');
