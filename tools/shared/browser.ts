import {
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
  chromium,
  firefox,
  type Page,
  webkit,
} from '@playwright/test';
import { newContext } from './context.ts';

const engines = { chromium, firefox, webkit };

const always = [
  '--disable-background-timer-throttling',
  '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding',
];
const withoutCard = [
  '--use-gl=angle',
  '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader',
  '--disable-accelerated-2d-canvas',
  '--disable-gpu-rasterization',
];
const withCard = ['--ignore-gpu-blocklist', '--enable-gpu-rasterization'];

export interface BrowserWish {
  browser: string;
  card?: boolean;
  args?: readonly string[];
}

export function startBrowser({ browser, card = false, args = [] }: BrowserWish): Promise<Browser> {
  if (!(browser in engines)) throw new Error(`--browser is one of ${Object.keys(engines).join(', ')}`);

  const own = process.env['CHECK_BROWSER'] ? { executablePath: process.env['CHECK_BROWSER'] } : {};

  if (browser !== 'chromium') return engines[browser as keyof typeof engines].launch(own);

  return chromium.launch({
    ...(card ? { channel: 'chromium' } : {}),
    ...own,
    args: [...always, ...(card ? withCard : withoutCard), ...args],
  });
}

export interface Seat {
  context: BrowserContext;
  problems: string[];
}

/** Nothing leaves this computer: not the pages' own requests, nor what a page tells the server to tell others. */
const toOthers = /\/api\/(create-room|report|contact|suggest)/;

export async function seatIn(
  browser: Browser,
  address: string,
  options: BrowserContextOptions = {},
): Promise<Seat> {
  const problems: string[] = [];
  const context = await newContext(browser, {
    viewport: { width: 1000, height: 700 },
    locale: 'en-US',
    serviceWorkers: 'block',
    extraHTTPHeaders: { 'x-forwarded-for': address },
    ...options,
  });
  const isHere = (url: string) => /^(localhost|127\.0\.0\.1)$/.test(new URL(url).hostname);

  await context.route('**/*', route => {
    const request = route.request();

    if (!isHere(request.url())) {
      // A link that somebody follows may lead anywhere; what a page fetches by itself may not.
      if (!request.isNavigationRequest()) problems.push(`outside: ${new URL(request.url()).host}`);

      return route.abort();
    }

    return request.method() === 'POST' && toOthers.test(request.url()) ? route.abort() : route.fallback();
  });
  await context.routeWebSocket(
    url => !isHere(url.href),
    socket => {
      problems.push(`outside: ${new URL(socket.url()).host}`);
      void socket.close({ code: 1008 });
    },
  );
  context.on('page', page => watch(page, problems));

  return { context, problems };
}

/** A lost connection writes its own lines in the console, and those are no fault of the page. */
const ofTheLine = /WebSocket|Failed to load resource|ERR_|NetworkError|NS_ERROR|connection/i;

function watch(page: Page, problems: string[]) {
  page.on('pageerror', error => problems.push(`error: ${(error.stack ?? error.message).slice(0, 600)}`));
  page.on('crash', () => problems.push('crash'));
  page.on('console', message => {
    if (message.type() === 'error' && !ofTheLine.test(message.text()))
      problems.push(`console: ${message.text().slice(0, 400)}`);
  });
}
