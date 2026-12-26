import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const code = readFileSync(join(__dirname, '../../app/follow/follow-worker.js'), 'utf8');
const texts = new URLSearchParams({ create: '{name} made a room', joined: '{name} joined a room' });
const here = 'http://localhost:23544/rereaggie/';

describe('the worker that brings the news of players you follow', () => {
  type Handler = (event: object) => void;

  let handlers: Record<string, Handler>;
  let shown: unknown[];
  let opened: string[];
  let pages: { focused: boolean; url: string }[];
  let isUp: boolean;

  const send = async (kind: string, event: object) => {
    let work: Promise<unknown> = Promise.resolve();

    handlers[kind]({ ...event, waitUntil: (promise: Promise<unknown>) => (work = promise) });
    await work;
  };
  const push = (news?: object) => send('push', { data: news && { json: () => news } });

  beforeEach(() => {
    handlers = {};
    shown = [];
    opened = [];
    pages = [];
    isUp = true;

    const self = {
      addEventListener: (kind: string, handler: Handler) => (handlers[kind] = handler),
      clients: {
        matchAll: () => Promise.resolve(pages),
        openWindow: (url: string) => Promise.resolve(opened.push(url)),
      },
      registration: {
        scope: here,
        showNotification: (...notice: unknown[]) => Promise.resolve(shown.push(notice)),
      },
    };

    new Function('self', 'location', 'fetch', code)(self, { href: `${here}worker.js?${texts}` }, () =>
      isUp ? Promise.resolve({ ok: true }) : Promise.reject(new Error('down')),
    );
  });

  it('tells who made a room and who joined one', async () => {
    await push({ event: 'create', rid: 'XdG_ei', name: 'Juno' });
    await push({ event: 'joined', rid: 'XdG_ei', name: 'Hazel' });

    expect(shown).toEqual([
      ['Juno made a room', { tag: 'XdG_ei', data: 'XdG_ei' }],
      ['Hazel joined a room', { tag: 'XdG_ei', data: 'XdG_ei' }],
    ]);
  });

  it('keeps quiet about the room on the screen, and about news it does not know', async () => {
    pages = [{ focused: true, url: `${here}#/XdG_ei` }];

    await push({ event: 'joined', rid: 'XdG_ei', name: 'Hazel' });
    await push({ event: 'joined', rid: '../else', name: 'Hazel' });
    await push({ event: 'custom', rid: 'other', name: 'Hazel' });
    await push();

    expect(shown).toEqual([]);
  });

  it('opens the room in this page, and on jiggie.fun while nothing serves this page', async () => {
    const close = jest.fn();
    const click = () => send('notificationclick', { notification: { data: 'XdG_ei', close } });

    await click();
    isUp = false;
    await click();

    expect(opened).toEqual([`${here}#/XdG_ei`, 'https://jiggie.fun/XdG_ei']);
    expect(close).toHaveBeenCalledTimes(2);
  });
});
