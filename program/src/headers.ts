import type { IncomingHttpHeaders, OutgoingHttpHeaders } from 'node:http';

const ofOneStep = [
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
];
const keptHere = ['set-cookie', 'strict-transport-security', 'alt-svc', 'content-security-policy'];

/** A server on this computer sees no provider behind an address, and makes no room without one. */
const localNetwork = { 'x-asnum': '64512' };

export function toServer(headers: IncomingHttpHeaders, { host }: URL, isLocal: boolean): OutgoingHttpHeaders {
  return isLocal
    ? { ...localNetwork, ...without(headers, ofOneStep), host }
    : { ...without(headers, [...ofOneStep, 'cookie']), host };
}

/** What a site elsewhere sends stands at this page's own address, so opened by itself it may run nothing. */
export function toPage(headers: IncomingHttpHeaders, isLocal: boolean): OutgoingHttpHeaders {
  return isLocal
    ? without(headers, ofOneStep)
    : {
        ...without(headers, [...ofOneStep, ...keptHere]),
        'content-security-policy': "sandbox; default-src 'none'",
        'x-content-type-options': 'nosniff',
      };
}

export function without(headers: IncomingHttpHeaders, names: readonly string[]): OutgoingHttpHeaders {
  return Object.fromEntries(Object.entries(headers).filter(([name]) => !names.includes(name)));
}
