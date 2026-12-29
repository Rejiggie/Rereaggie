import type { CDPSession, Page } from '@playwright/test';
import { setTimeout as sleep } from 'node:timers/promises';

export interface Spot {
  x: number;
  y: number;
}

/** What a player does at the table. Where the hand is goes by the clock, so a slow page is moved as far as a quick one. */
export interface Hand {
  press(at: Spot): Promise<void>;
  move(to: Spot): Promise<void>;
  lift(at: Spot): Promise<void>;
  startBox(at: Spot): Promise<void>;
  moveTable(from: Spot, reach: Spot, seconds: number): Promise<void>;
  zoom(at: Spot, seconds: number): Promise<void>;
  goCloser(at: Spot): Promise<void>;
}

export async function circle(
  from: Spot,
  reach: Spot,
  seconds: number,
  move: (to: Spot) => Promise<void>,
): Promise<void> {
  const startedAt = performance.now();
  const rounds = Math.max(1, Math.round(seconds * 0.7));

  for (let part = 0; part < 1;) {
    part = Math.min(1, (performance.now() - startedAt) / (seconds * 1000));
    await move({
      x: from.x + reach.x * Math.sin(2 * Math.PI * rounds * part),
      y: from.y + reach.y * Math.sin(2 * Math.PI * (rounds + 1) * part),
    });
  }
}

export function mouseOf({ mouse }: Page): Hand {
  const press = async ({ x, y }: Spot, button: 'left' | 'right' = 'left') => {
    await mouse.move(x, y);
    await mouse.down({ button });
  };

  return {
    press,
    move: ({ x, y }) => mouse.move(x, y),
    lift: () => mouse.up(),
    startBox: at => press(at),
    moveTable: async (from, reach, seconds) => {
      await press(from, 'right');
      await circle(from, reach, seconds, ({ x, y }) => mouse.move(x, y));
      await mouse.up({ button: 'right' });
    },
    zoom: async ({ x, y }, seconds) => {
      await mouse.move(x, y);

      // Twenty in and twenty out, as often as it takes: it ends as large as it began.
      for (let step = 0, end = Date.now() + seconds * 1000; Date.now() < end || step % 40; step++) {
        await mouse.wheel(0, step % 40 < 20 ? -100 : 100);
        await sleep(30);
      }
    },
    goCloser: async ({ x, y }) => {
      await mouse.move(x, y);

      for (let step = 0; step < 10; step++) {
        await mouse.wheel(0, -100);
        await sleep(30);
      }
    },
  };
}

const pinchOut = 90;

export function fingersOf(devtools: CDPSession): Hand {
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...spots: Spot[]) =>
    devtools
      .send('Input.dispatchTouchEvent', { type, touchPoints: spots.map((spot, id) => ({ ...spot, id })) })
      .then(() => undefined);
  const two = ({ x, y }: Spot, apart: number): Spot[] => [
    { x: x - apart, y: y - apart / 3 },
    { x: x + apart, y: y + apart / 3 },
  ];

  return {
    press: at => send('touchStart', at),
    move: to => send('touchMove', to),
    lift: () => send('touchEnd'),
    startBox: async at => {
      await send('touchStart', at);
      await send('touchEnd');
      await send('touchStart', at);
    },
    moveTable: async (from, reach, seconds) => {
      await send('touchStart', ...two(from, pinchOut));
      await circle(from, reach, seconds, to => send('touchMove', ...two(to, pinchOut)));
      await send('touchEnd');
    },
    zoom: async (at, seconds) => {
      await send('touchStart', ...two(at, pinchOut));
      await circle({ x: 0, y: 0 }, { x: 0.6, y: 0 }, seconds, ({ x }) =>
        send('touchMove', ...two(at, pinchOut * Math.exp(x))),
      );
      await send('touchEnd');
    },
    goCloser: async at => {
      await send('touchStart', ...two(at, pinchOut));

      for (let step = 1; step <= 30; step++) {
        await send('touchMove', ...two(at, pinchOut * (1 + step / 15)));
        await sleep(16);
      }

      await send('touchEnd');
    },
  };
}
