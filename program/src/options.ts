import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getAsset, isSea } from 'node:sea';
import { parseArgs } from 'node:util';
import {
  developerPort,
  folderNamed,
  isOnThisComputer,
  pageFolder,
  portNamed,
  programPort,
  serverAt,
} from './address.ts';

export interface Settings {
  version: string;
  releases: string;
  server: string;
}

export interface Options {
  server: URL;
  page: string;
  port: number;
  folder: string;
  isWindow: boolean;
  isDirect: boolean;
}

export const usage = `Shows Re:reaggie on this computer, with the rooms of jiggie.fun or of another Reaggie server.

  --server <address>   whose rooms, such as http://localhost:3000   (https://jiggie.fun)
  --no-direct          jiggie.fun's rooms without its direct address, ws.jiggie.fun
  --page <where>       the folder with the built page, or the address where it is built at every change
  --port <number>      (${programPort}, and ${developerPort} beside a server on this computer)
  --folder <name>      the folder of the address the page is in   (${pageFolder})
  --window             opens the page, and ends after the last one is closed;
                       the program that players download does so unless it gets --no-window`;

export function settings(): Settings {
  const { version, releases, server } = JSON.parse(
    isSea()
      ? getAsset('settings.json', 'utf8')
      : readFileSync(join(import.meta.dirname, '../../package.json'), 'utf8'),
  ) as Partial<Settings>;

  return { version: version ?? '', releases: releases ?? '', server: server ?? 'https://jiggie.fun' };
}

export function optionsFrom(given: string[], { server: usual }: Settings, isPacked = isSea()): Options {
  const { values } = parseArgs({
    args: given,
    allowNegative: true,
    options: {
      server: { type: 'string', default: usual },
      page: { type: 'string', default: '' },
      port: { type: 'string' },
      folder: { type: 'string', default: pageFolder },
      window: { type: 'boolean', default: isPacked },
      direct: { type: 'boolean', default: true },
    },
  });
  const server = serverAt(values.server);

  if (!server) throw new Error(`"${values.server}" isn't the address of a server.`);

  const usualPort = isOnThisComputer(server) ? developerPort : programPort;
  const port = values.port === undefined ? usualPort : portNamed(values.port);

  if (!port) throw new Error(`"${values.port}" isn't a port.`);
  if (!isPacked && !values.page) throw new Error('--page is missing.');

  const { page, window: isWindow, direct: isDirect } = values;

  return { server, page, port, folder: folderNamed(values.folder), isWindow, isDirect };
}
