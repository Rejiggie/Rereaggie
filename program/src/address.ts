/** Kept for good: a browser keeps accounts and settings by address. */
export const programPort = 23544;
export const developerPort = 23545;
export const pageFolder = '/rereaggie/';

const loopback = ['localhost', '127.0.0.1', '[::1]'];

export function serverAt(text: string): URL | undefined {
  const url = URL.parse(text);

  return url && /^https?:$/.test(url.protocol) && url.pathname === '/' && !url.search ? url : undefined;
}

export function portNamed(text: string): number | undefined {
  const port = Number(text);

  return Number.isInteger(port) && port > 0 && port < 65_536 ? port : undefined;
}

export function isOnThisComputer({ hostname }: URL): boolean {
  return loopback.includes(hostname) || hostname.endsWith('.localhost');
}

export function directLineTo({ origin }: URL): URL | undefined {
  return origin === 'https://jiggie.fun' ? new URL('https://ws.jiggie.fun') : undefined;
}

export function hostsAt(port: number): string[] {
  return loopback.map(name => `${name}:${port}`);
}

export function folderNamed(name: string): string {
  return `/${name}/`.replace(/\/+/g, '/');
}
