import { placeOf } from '../addon/room.ts';
import type { Opening } from './window.ts';

const theirSite = 'https://jiggie.fun';
const theirHosts = ['jiggie.fun', 'www.jiggie.fun'];
const pagesOfBoth = /^\/(bingo|lorecomics)\/?$/;
const longest = 2_000;
const atMost = 5;
const withinMs = 10_000;

export type Way = { window: string } | { browser: string };

export interface LinkParts {
  server: string;
  page(): string;
  open(address: string, as: Opening): Promise<void>;
  isAnotherThere(): Promise<boolean>;
  remember(as: Opening): void;
  browse(address: string): Promise<boolean>;
}

export function linkIn(text: string): URL | undefined {
  const url = text.length <= longest ? URL.parse(text) : null;

  return url && /^https?:$/.test(url.protocol) && !url.username && !url.password ? url : undefined;
}

function isOfPage({ origin, pathname }: URL, page: string): boolean {
  const own = new URL(page);

  return origin === own.origin && pathname.startsWith(own.pathname);
}

export function wayTo(url: URL, page: string, server: string): Way | undefined {
  const { href, origin, hostname, port, pathname, hash } = url;

  if (origin === new URL(page).origin) return isOfPage(url, page) ? { window: href } : undefined;

  if (server === theirSite && theirHosts.includes(hostname) && !port) {
    const place = pagesOfBoth.test(pathname)
      ? `#${pathname.replace(/\/$/, '')}`
      : placeOf(theirSite + pathname + hash, theirSite);

    if (place) return { window: page + place };
  }

  return { browser: href };
}

export class Links {
  private readonly _parts: LinkParts;
  private _times: number[] = [];

  constructor(parts: LinkParts) {
    this._parts = parts;
  }

  async follow(text: string, from: Opening = 'window'): Promise<number> {
    const { server, page, open, browse } = this._parts;
    const url = linkIn(text);
    const way = url && wayTo(url, page(), server);

    if (!way) return 400;
    if (this.isTooMuch()) return 429;

    try {
      if ('browser' in way) return (await browse(way.browser)) ? 204 : 500;

      await open(way.window, from);

      return 204;
    } catch {
      return 500;
    }
  }

  async show(text: string, as: unknown): Promise<number> {
    const { page, open, isAnotherThere, remember } = this._parts;
    const url = linkIn(text);

    if (!url || !isOfPage(url, page()) || (as !== 'window' && as !== 'tab')) return 400;
    if (this.isTooMuch()) return 429;

    try {
      const isThere = isAnotherThere();

      await open(url.href, as);
      if (!(await isThere)) return 504;

      remember(as);

      return 204;
    } catch {
      return 500;
    }
  }

  private isTooMuch(): boolean {
    const now = performance.now();

    this._times = this._times.filter(time => now - time < withinMs);
    if (this._times.length >= atMost) return true;
    this._times.push(now);

    return false;
  }
}
