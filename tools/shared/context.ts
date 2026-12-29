import type { Browser, BrowserContext, BrowserContextOptions, Page } from '@playwright/test';

/** Every page of a check is opened in one of these: no link in it starts another program of this computer. */
export async function newContext(
  browser: Browser,
  options?: BrowserContextOptions,
  getsTours = false,
  getsWelcome = false,
): Promise<BrowserContext> {
  const context = await browser.newContext(options);

  await context.addInitScript(stayInBrowser);
  if (!getsTours) await context.addInitScript(knowTours);
  if (!getsWelcome) await context.addInitScript(knowWelcome);
  context.on('page', visitAnew);

  return context;
}

/** Behind the # another address is the same page to a browser, which then doesn't load it again. */
function visitAnew(page: Page) {
  const go = page.goto.bind(page);

  page.goto = async (address, options) => {
    if (page.url() !== 'about:blank') await go('about:blank');

    return go(address, options);
  };
}

/** For somebody new a tour starts by itself, in the middle of a check that waits a moment. */
function knowTours() {
  if (origin === 'null') return;

  localStorage.setItem('rejiggie-tours', JSON.stringify(['playing', 'making', 'studio', 'bingo']));
}

function knowWelcome() {
  if (origin === 'null') return;

  localStorage.setItem('rejiggie-reaggie-welcomed', 'yes');
}

function stayInBrowser() {
  const inBrowser = ['http:', 'https:', 'blob:', 'data:', 'about:', 'javascript:'];

  const hold = (event: Event) => {
    for (const target of event.composedPath()) {
      const address = target instanceof Element && target.matches('a, area') && target.getAttribute('href');

      if (address && !inBrowser.includes(URL.parse(address, document.baseURI)?.protocol ?? ''))
        event.preventDefault();
    }
  };

  for (const kind of ['click', 'auxclick']) addEventListener(kind, hold, { capture: true });
}
