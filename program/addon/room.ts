const otherPages = [
  'account',
  'api',
  'assets',
  'bingo',
  'comics',
  'login',
  'lorecomics',
  'notice',
  'offline',
  'playground',
  'viewer',
];

export function placeOf(address: string | undefined, site: string): string {
  const url = URL.parse(address ?? '');

  if (url?.origin !== site) return '';

  const [, first = '', second] = url.pathname.split('/');

  if (first === 'rereaggie' && !second) return /^#\/[^/?#]+$/.test(url.hash) ? url.hash : '';

  return first && !second && !otherPages.includes(first) ? `#/${first}` : '';
}

export function isOf(address: string | undefined, site: string): boolean {
  return URL.parse(address ?? '')?.origin === site;
}
