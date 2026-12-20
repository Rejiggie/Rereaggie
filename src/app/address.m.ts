export function isLoopback(hostname: string): boolean {
  return (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname === '127.0.0.1' ||
    hostname === '[::1]'
  );
}

/** Their test sites have rooms of their own; their page tells them apart in the same way. */
function hasDirectLine(host: string): boolean {
  return /^(?!(?:dev|pte)\.)(?:[\w-]+\.)?jiggie\.fun$/.test(host);
}

/** Their own page is at the top of its site, so this one can only stand in a folder beside it. */
function isBesideTheirs(page: string, origin: string): boolean {
  const at = URL.parse(page);

  return at?.origin === origin && at.pathname !== '/' && !isLoopback(at.hostname);
}

export class ReaggieAddress {
  readonly base: string = '';
  readonly isOwnHost: boolean = false;

  readonly isTheirSite: boolean = false;

  isDirect = false;

  readonly own = new Map<string, string>();

  constructor(origin: string, ownHost = '', page = '') {
    if (!URL.canParse(origin)) return;

    const { protocol, host, hostname, pathname } = new URL(origin);
    const isOwnHost = !!ownHost && host === ownHost;

    if (!/^https?:$/.test(protocol) || !(isOwnHost || isLoopback(hostname))) return;

    this.base = `${protocol}//${host}${pathname.replace(/\/+$/, '')}`;
    this.isOwnHost = isOwnHost;
    this.isTheirSite = isOwnHost && isBesideTheirs(page, origin);
    this.isDirect = isOwnHost && hasDirectLine(host);
  }

  get socket(): string | undefined {
    if (this.isDirect) return 'wss://ws.jiggie.fun/ws';

    return this.base ? `${this.base.replace(/^http/, 'ws')}/ws` : undefined;
  }

  api(path: string): string | undefined {
    return this.base ? `${this.base}/${path}` : undefined;
  }

  picture(image: string): string | undefined {
    const own = this.own.get(image);

    if (own) return own;

    return /^[\w./-]+$/.test(image) && !/(^|\/)\.\.(\/|$)/.test(image)
      ? this.api(`assets/pictures/${image}`)
      : undefined;
  }
}
