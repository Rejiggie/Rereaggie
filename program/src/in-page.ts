import type { Opening } from './window.ts';

export interface News {
  version: string;
  address: string;
}

export type Told = { news: News } | { go: string };

export const lineAddress = '/__program/line';
export const openAddress = '/__program/open';
export const shownAddress = '/__program/shown';
export const openingHeader = 'x-rereaggie-as';

/** A page of another site can't send this along without being asked for it first, and nothing here answers that. */
export const sign = 'x-rereaggie';

export function inPage(
  address: string,
  newerIn: Record<string, string>,
  linkAddress: string,
  showAddress: string,
  sign: string,
  openingHeader: string,
) {
  let news: News | undefined;

  const standsIn: Opening = matchMedia('(display-mode: browser)').matches ? 'tab' : 'window';

  const ask = (to: string, body: string, as?: Opening) =>
    fetch(to, { method: 'POST', headers: { [sign]: '1', ...(as && { [openingHeader]: as }) }, body });

  const openIn = ({ detail }: CustomEvent<unknown>) => {
    if (detail !== 'tab' && detail !== 'window') return;

    void ask(showAddress, location.href, detail).then(
      ({ ok }) => (ok ? window.close() : undefined),
      () => undefined,
    );
  };

  const showNews = () => {
    const footer = document.querySelector('footer');

    if (!news || !footer || footer.querySelector('[data-program-news]')) return;

    const link = document.createElement('a');
    const text = newerIn[document.documentElement.lang.slice(0, 2)] ?? newerIn['en'] ?? '';

    link.href = news.address;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = text.replace('{version}', news.version);
    link.dataset['programNews'] = '';
    link.style.cssText = 'font-size: .75rem; color: var(--p-text-muted-color)';
    footer.append(link);
  };

  const hear = ({ data }: MessageEvent<string>) => {
    const told = JSON.parse(data) as Told;

    if ('go' in told) return location.replace(told.go);

    if (!news) setInterval(showNews, 1000);
    news = told.news;
    showNews();
  };

  const open = () => {
    const line = new WebSocket(`ws://${location.host}${address}`);

    line.onmessage = hear;
    line.onclose = () => setTimeout(open, 1000);
  };

  const isOfRooms = ({ host }: HTMLAnchorElement) => {
    const site = document.querySelector<HTMLMetaElement>('meta[name="reaggie-site"]');
    const rooms = site && new URL(site.content).host;

    return host === rooms || host === `www.${rooms}`;
  };

  const follow = (event: MouseEvent) => {
    const link = (event.target as Element).closest<HTMLAnchorElement>('a[href]');

    if (!link || event.defaultPrevented || event.button > 1 || !/^https?:$/.test(link.protocol)) return;

    const asksForTab = event.button === 1 || event.ctrlKey || event.shiftKey || event.metaKey;

    if (link.target !== '_blank' && !asksForTab) return;
    if (standsIn === 'tab' && !isOfRooms(link)) return;

    const { href } = link;
    const itself = () => void window.open(href, '_blank', 'noopener,noreferrer');

    event.preventDefault();
    void ask(linkAddress, href, standsIn === 'tab' ? standsIn : undefined).then(
      ({ ok, status }) => (ok || status === 429 ? undefined : itself()),
      itself,
    );
  };

  document.addEventListener('click', follow);
  document.addEventListener('auxclick', follow);
  document.addEventListener('rereaggie:open-in', openIn as EventListener);
  open();
}

export function inPageScript(newerIn: Record<string, string>): string {
  const given = [lineAddress, newerIn, openAddress, shownAddress, sign, openingHeader].map(value =>
    JSON.stringify(value),
  );

  return `(${inPage})(${given.join(', ')})`;
}
