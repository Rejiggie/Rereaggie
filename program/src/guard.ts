import type { IncomingHttpHeaders } from 'node:http';

export interface Door {
  origin: string;
  isOpenToTools: boolean;
}

export function mayAsk(headers: IncomingHttpHeaders, { origin, isOpenToTools }: Door): boolean {
  const site = headers['sec-fetch-site'];

  if (site === 'same-origin') return true;
  if (isOpenToTools && headers['sec-fetch-mode'] === 'navigate') return true;
  if (site) return false;
  if (headers.origin) return headers.origin === origin;
  if (headers.referer) return headers.referer.startsWith(`${origin}/`);

  return isOpenToTools;
}

export function mayConnect(headers: IncomingHttpHeaders, { origin }: Door): boolean {
  return headers.origin === origin;
}

export function isVisit(headers: IncomingHttpHeaders): boolean {
  return headers['sec-fetch-mode'] === 'navigate' && headers['sec-fetch-site'] !== 'same-origin';
}
