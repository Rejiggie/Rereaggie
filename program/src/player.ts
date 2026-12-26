import type { Server } from 'node:http';
import { setTimeout as pause } from 'node:timers/promises';
import { Desk, askToLeave, runningAt } from './desk.ts';
import { Gateway, type GatewayParts } from './gateway.ts';
import { Links } from './links.ts';
import { isNewer, newsFrom } from './news.ts';
import { showNotice } from './notice.ts';
import { OpenPages, type Patience } from './open-pages.ts';
import type { Opening } from './window.ts';

export interface PlayerParts extends Omit<GatewayParts, 'own'> {
  version: string;
  releases: string;
  open(address: string, as?: Opening): Promise<void>;
  remember(as: Opening): void;
  browse(address: string): Promise<boolean>;
  end(): void;
  patience?: Patience;
}

/** Longer than a page in the background takes to notice that its line is gone: its timers run once a minute there. */
const usualPatience = { first: 180_000, after: 75_000, empty: 20_000 };
const newsMs = 24 * 60 * 60_000;
const againMs = 1_000;

export async function play(parts: PlayerParts): Promise<void> {
  const { version, port, server, open, remember, browse, end, patience = usualPatience } = parts;
  const said = { version, server: server.url.origin };
  const pages = new OpenPages(patience, () => finish());
  const links: Links = new Links({
    server: said.server,
    page: (): string => gateway.address,
    open,
    isAnotherThere: () => pages.another(),
    remember,
    browse,
  });
  const gateway = new Gateway({ ...parts, own: new Desk(said, pages, () => finish(), links) });
  const finish = () => {
    pages.stop();
    gateway.close();
    end();
  };

  if (!(await took(gateway))) {
    const running = await runningAt(port);

    if (running?.server === said.server && !isNewer(version, running.version)) {
      pages.stop();

      return open(gateway.address);
    }

    if (running?.server === said.server) await askToLeave(port);
    if (!running || running.server !== said.server || !(await tookAtLast(gateway))) {
      await waitWithNotice(gateway, pages, open);
      void tellNews(parts, pages);

      return;
    }
  }

  void tellNews(parts, pages);
  await open(gateway.address);
  // A browser that was never used before can open its window and forget the page.
  void pages.isAskedFor().then(isAsked => (isAsked ? undefined : open(gateway.address)));
}

async function took(gateway: Gateway): Promise<boolean> {
  try {
    await gateway.listen();

    return true;
  } catch {
    return false;
  }
}

async function tookAtLast(gateway: Gateway): Promise<boolean> {
  for (let turn = 0; turn < 20; turn++) {
    if (await took(gateway)) return true;
    await pause(250);
  }

  return false;
}

async function waitWithNotice(gateway: Gateway, pages: OpenPages, open: PlayerParts['open']): Promise<void> {
  const notice: { address: string; server: Server } = await showNotice(gateway.address, pages);

  await open(notice.address);
  while (!(await took(gateway))) await pause(againMs);

  pages.tell({ go: gateway.address });
  notice.server.close();
}

async function tellNews({ releases, version }: PlayerParts, pages: OpenPages): Promise<void> {
  for (;;) {
    const news = await newsFrom(releases, version);

    if (news) return pages.tell({ news });
    await pause(newsMs, undefined, { ref: false });
  }
}
