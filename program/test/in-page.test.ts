import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { inPageScript } from '../src/in-page.ts';

function pageIn(shown: 'tab' | 'window') {
  const listeners: Record<string, (event: object) => void> = {};
  const asked: [string, Record<string, string>, string][] = [];
  let closed = 0;
  let status = 204;
  const stand = {
    document: {
      addEventListener: (name: string, act: (event: object) => void) => (listeners[name] = act),
      querySelector: () => ({ content: 'https://jiggie.fun' }),
    },
    window: { open: () => undefined, close: () => closed++ },
    location: { host: 'localhost:23544', href: 'http://localhost:23544/rereaggie/#/junos-room' },
    matchMedia: (query: string) => ({ matches: query === '(display-mode: browser)' && shown === 'tab' }),
    WebSocket: class {},
    fetch: async (address: string, { headers, body }: { headers: Record<string, string>; body: string }) => {
      asked.push([address, headers, body]);

      return { ok: status < 300, status };
    },
  };

  new Function(...Object.keys(stand), inPageScript({}))(...Object.values(stand));

  return {
    asked,
    closed: () => closed,
    answers: (code: number) => (status = code),
    wants: async (detail: unknown) => {
      listeners['rereaggie:open-in']!({ detail });
      await pause(0);
    },
    follow: async (href: string) => {
      let isKept = false;
      const { protocol, host } = new URL(href);

      listeners['click']!({
        button: 0,
        defaultPrevented: false,
        target: { closest: () => ({ href, protocol, host, target: '_blank' }) },
        preventDefault: () => (isKept = true),
      });
      await pause(0);

      return isKept;
    },
  };
}

describe('the page in the program', () => {
  test('asks for the way that is wanted, and closes once that is opened', async () => {
    for (const [shown, wanted] of [
      ['window', 'tab'],
      ['tab', 'window'],
    ] as const) {
      const page = pageIn(shown);

      await page.wants(wanted);
      assert.deepEqual(page.asked, [
        [
          '/__program/shown',
          { 'x-rereaggie': '1', 'x-rereaggie-as': wanted },
          'http://localhost:23544/rereaggie/#/junos-room',
        ],
      ]);
      assert.equal(page.closed(), 1);
    }
  });

  test('stays when the program opened nothing, and ignores any other way', async () => {
    const page = pageIn('window');

    for (const other of ['amber', '', undefined, null]) await page.wants(other);
    assert.deepEqual(page.asked, []);
    page.answers(429);
    await page.wants('tab');
    assert.equal(page.closed(), 0);
  });

  test('in a tab the browser follows every link but those to the rooms', async () => {
    const page = pageIn('tab');

    for (const link of [
      'https://elsewhere.test/a',
      'http://localhost:23544/rereaggie/#/rules',
      'https://ws.jiggie.fun/junos-room',
      'https://jiggie.fun.elsewhere.test/junos-room',
    ])
      assert.ok(!(await page.follow(link)), link);

    assert.ok(await page.follow('https://jiggie.fun/junos-room'));
    assert.ok(await page.follow('https://www.jiggie.fun/junos-room'));
    assert.deepEqual(
      page.asked.map(([address, headers]) => [address, headers['x-rereaggie-as']]),
      Array(2).fill(['/__program/open', 'tab']),
    );
  });

  test('in the window the program gets every link', async () => {
    const page = pageIn('window');

    assert.ok(await page.follow('https://elsewhere.test/a'));
    assert.ok(await page.follow('https://jiggie.fun/junos-room'));
    assert.deepEqual(
      page.asked.map(([, headers]) => headers),
      Array(2).fill({ 'x-rereaggie': '1' }),
    );
  });
});
