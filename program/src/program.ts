import { isSea } from 'node:sea';
import { getCACertificates, setDefaultCACertificates } from 'node:tls';
import { directLineTo, serverAt } from './address.ts';
import { Gateway } from './gateway.ts';
import { type Options, optionsFrom, settings, usage } from './options.ts';
import { filesIn, packedFiles } from './page-files.ts';
import { play } from './player.ts';
import { ServerLine } from './server-line.ts';
import { keepOpening, openPage, openWindow, started, tabCommand } from './window.ts';

const known = settings();

if (process.argv.includes('--help')) console.log(usage);
else await start(wanted());

function wanted(): Options {
  try {
    return optionsFrom(process.argv.slice(2), known);
  } catch (problem) {
    console.error(`${(problem as Error).message}\n\n${usage}`);
    process.exit(2);
  }
}

async function start(options: Options): Promise<void> {
  const { server: url, page: where, port, folder, isWindow, isDirect } = options;

  // A virus scanner or a school's network can stand in between, with a certificate that only this computer knows.
  setDefaultCACertificates([...new Set([...getCACertificates('bundled'), ...getCACertificates('system')])]);

  const pageAddress = serverAt(where);
  const page = pageAddress ? new ServerLine({ url: pageAddress }) : where ? filesIn(where) : packedFiles()!;
  const directUrl = isDirect ? directLineTo(url) : undefined;
  const server = new ServerLine({ url, direct: directUrl && { url: directUrl } });
  const parts = { server, page, port, folder };

  if (isWindow && !pageAddress) {
    // macOS shows an app that runs instead of starting it again, so the app itself is over at once.
    if (process.platform === 'darwin' && isSea() && !process.argv.includes('--window')) {
      await started([process.execPath, [...process.argv.slice(2), '--window']]);
      process.exit();
    }

    process.on('uncaughtException', () => undefined);

    return play({
      ...parts,
      ...known,
      server: parts.server,
      open: openPage,
      remember: keepOpening,
      browse: address => started(tabCommand(address)),
      end: () => process.exit(),
    });
  }

  const gateway = new Gateway(parts);

  try {
    await gateway.listen();
  } catch {
    console.error(`Port ${port} is taken: give another with --port.`);
    process.exit(1);
  }

  if (isWindow) await openWindow(gateway.address);

  console.log(`Re:reaggie: ${gateway.address}`);
  console.log(`Everything else at that address is ${url.origin}. Ctrl+C stops it.`);
}
