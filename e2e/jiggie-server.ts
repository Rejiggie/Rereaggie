import { Browser, BrowserContext, Page, expect } from '@playwright/test';
import { encodeGroupIds, encodeMerge, encodePlacements, readRoomSync } from '../src/app/transport/codec.m';
import { newContext } from '../tools/shared/context';
import { pieceAt, pngOfRows, settled } from './board';

export const reaggie = (process.env['REAGGIE_LOCAL'] ?? '').replace(/\/$/, '');

export const isLocal = /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(reaggie);

export function testPicture(width = 800, height = 450, blue = 0.6): Buffer {
  return pngOfRows(width, height, y => {
    const row = Buffer.alloc(width * 3);

    for (let x = 0; x < width; x++) {
      const line = x % 50 < 3 || y % 50 < 3;
      const light = 0.35 + (0.6 * y) / height;

      row[x * 3] = line ? 20 : Math.round(255 * light * (x / width));
      row[x * 3 + 1] = line ? 20 : Math.round(255 * light * (1 - x / width));
      row[x * 3 + 2] = line ? 20 : Math.round(255 * light * blue);
    }

    return row;
  });
}

const apart = (piece: number): [number, number] => [
  300 + (piece % 6) * 650,
  300 + Math.floor(piece / 6) * 560,
];

export const inPlaceButTheLast = (piece: number): [number, number] => [
  Math.round((piece % 6) * 444.44) + (piece === 23 ? 900 : 0),
  Math.floor(piece / 6) * 375,
];

export async function makeRoom(
  fields: Record<string, string> = {},
  placeOf = apart,
  pictures = 1,
): Promise<{ id: string; secret: string }> {
  const count = 24;
  const sets = Array.from({ length: pictures }, (_, set) => set);
  const form = new FormData();
  const all: Record<string, string> = {
    size: sets.map(() => '800,450').join(';'),
    pieces: `${count * pictures}`,
    name: `r-${Date.now().toString(36)}`,
    autism: '2',
    tabSize: '0.1',
    jitter: '0.04',
    cornerJitter: '0.008',
    ...fields,
  };

  for (const set of sets)
    form.append(
      'files',
      new Blob([new Uint8Array(testPicture(800, 450, 0.6 + set * 0.3))], { type: 'image/png' }),
      `r-${set}.png`,
    );

  form.append(
    'layouts',
    JSON.stringify(
      sets.map(set => ({
        bags: [
          {
            id: 0,
            name: 'Default Bag',
            color: '#ffffff',
            pieces: Array.from({ length: count }, (_, i) => i),
            presolved: false,
          },
        ],
        setConfig: { cols: 6, rows: 4 },
        positions: Array.from({ length: count }, (_, piece) => placeOf(piece + set * count)),
      })),
    ),
  );

  for (const [key, value] of Object.entries(all)) form.append(key, value);

  const answer = (await (
    await fetch(`${reaggie}/api/create-room`, { method: 'POST', body: form, headers: { 'x-asnum': '64512' } })
  ).json()) as { id?: string; secret?: string; error?: unknown };

  expect(answer.error).toBeUndefined();

  return { id: answer.id ?? '', secret: answer.secret ?? '' };
}

let contextCount = 0;

export async function localContext(
  browser: Browser,
  own: string,
  viewport = { width: 1366, height: 768 },
  getsTours = false,
  getsWelcome = false,
): Promise<BrowserContext> {
  const allowed = new Set([new URL(own).host, new URL(reaggie).host]);
  const address = `10.${process.pid % 250}.${contextCount++ % 250}.1`;
  const context = await newContext(
    browser,
    { viewport, serviceWorkers: 'block', extraHTTPHeaders: { 'x-forwarded-for': address } },
    getsTours,
    getsWelcome,
  );

  addresses.set(context, address);

  await context.route('**/*', route => {
    const url = new URL(route.request().url());

    return allowed.has(url.host) ? route.fallback() : route.abort();
  });
  await context.routeWebSocket(
    url => !allowed.has(url.host),
    socket => socket.close({ code: 1008 }),
  );

  return context;
}

export async function openHere(page: Page, room: string, name: string, secret = ''): Promise<void> {
  await page.addInitScript(
    ([id, key, called]) => {
      if (key) localStorage.setItem('rejiggie-reaggie-secrets', JSON.stringify({ [id]: key }));

      localStorage.setItem('rejiggie-profile', JSON.stringify({ name: called, color: '#46baff' }));
    },
    [room, secret, name] as const,
  );
  await page.goto(`./#/${room}`);
  await page.getByRole('button', { name: 'Menu', exact: true }).waitFor({ timeout: 20_000 });
  if (page.viewportSize()!.width > 640) await page.locator('rejiggie-roster').waitFor();
  await expect.poll(() => roomOf(page), { timeout: 20_000 }).toBeTruthy();
}

export function roomOf(page: Page): Promise<Record<string, unknown> | undefined> {
  return page.evaluate(() => {
    const debug = window as unknown as {
      ng: { getComponent(el: Element): { reaggie: { replica: { room?: Record<string, unknown> } } } };
    };

    return debug.ng.getComponent(document.querySelector('ng-component')!).reaggie.replica.room;
  });
}

export const cutOff = { code: 1013 };

export async function closeAll(browser: Browser): Promise<void> {
  await Promise.all(browser.contexts().map(context => context.close()));
}

/** Their page gives up on a picture after half a minute and then shows no chat: a busy computer needs longer. */
export async function waitLongerThere(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const wait = window.setTimeout.bind(window);

    window.setTimeout = ((run: TimerHandler, ms?: number, ...rest: unknown[]) =>
      wait(run, ms === 30_000 ? 240_000 : ms, ...rest)) as typeof window.setTimeout;
  });
}

export async function openThere(page: Page, room: string, name: string): Promise<void> {
  await waitLongerThere(page);
  await page.addInitScript(() => localStorage.setItem('help-dismissed', 'yes'));
  await page.goto(`${reaggie}/${room}/`, { waitUntil: 'domcontentloaded' });
  await page.getByPlaceholder('Enter your name here').fill(name);
  await page.getByRole('button', { name: 'Join the room' }).click();
}

export async function drawnThere(page: Page): Promise<void> {
  await expect(page.locator('main canvas').first()).toBeVisible();
  await openChatThere(page);
  await page.getByPlaceholder('Enter message here').press('Enter');
  await expect(page.getByText(/^Loading/)).toHaveCount(0, { timeout: 30_000 });
}

export async function sayThere(page: Page, text: string): Promise<void> {
  const field = page.getByPlaceholder('Enter message here');

  await openChatThere(page);
  await field.fill(text);
  await field.press('Enter');
}

async function openChatThere(page: Page) {
  const field = page.getByPlaceholder('Enter message here');

  await expect(async () => {
    if (!(await field.isVisible())) await page.locator('body').press('Enter');

    await expect(field).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 30_000 });
}

interface Frame {
  type: string;
  [key: string]: unknown;
}

export async function saying(context: BrowserContext, frames: Frame[]): Promise<void> {
  await context.routeWebSocket(/\/ws/, socket => {
    const server = socket.connectToServer();

    server.onMessage(data => {
      socket.send(data);

      if (typeof data === 'string' && (JSON.parse(data) as Frame).type === 'ready')
        frames.forEach(frame => socket.send(JSON.stringify(frame)));
    });
    socket.onMessage(data => server.send(data));
  });
}

export const addresses = new WeakMap<BrowserContext, string>();

export async function joinPieces(
  room: string,
  name: string,
  count: number,
  address: string,
  sayAfter: readonly string[] = [],
  selecting?: { pieces: readonly number[]; seen: () => Promise<void>; joined: () => Promise<void> },
): Promise<void> {
  const Socket = WebSocket as unknown as new (url: string, options: object) => WebSocket;
  const socket = new Socket(`${reaggie.replace(/^http/, 'ws')}/ws`, {
    headers: { 'x-forwarded-for': address },
  });
  let me = -1;
  let held: ReturnType<typeof readRoomSync>;

  socket.binaryType = 'arraybuffer';
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('The local room did not answer.')), 8000);

    socket.onopen = () =>
      socket.send(
        JSON.stringify({
          type: 'user',
          name,
          color: '#ffb900',
          room,
          secret: '',
          token: '',
          ts: 0,
          bingoToken: '',
        }),
      );
    socket.onmessage = event => {
      if (typeof event.data !== 'string') {
        const view = new DataView(event.data as ArrayBuffer);

        if (view.getUint8(0) === 0x70) held = readRoomSync(view);

        return;
      }

      const message = JSON.parse(event.data) as { type: string; id?: number };

      if (message.type === 'me') me = Number(message.id);

      if (message.type === 'ready') {
        clearTimeout(timer);
        resolve();
      }
    };
  });

  const [set] = held!.sets;
  const cell = { width: set.width / set.cols, height: set.height / set.rows };
  const groupOf = (index: number) => held!.groups.find(group => group.indices.includes(index))!;
  const first = groupOf(0);
  const corner = { x: first.x - cell.width / 2, y: first.y - cell.height / 2 };
  let whole = first.id;

  if (selecting) {
    socket.send(
      encodeGroupIds(
        0x04,
        me,
        selecting.pieces.map(index => groupOf(index).id),
      ),
    );
    await selecting.seen();
  }

  for (let index = 1; index < count; index++) {
    const { id } = groupOf(index);
    const [col, row] = [index % set.cols, Math.floor(index / set.cols)];
    const spot = { id, x: corner.x + (col + 0.5) * cell.width, y: corner.y + (row + 0.5) * cell.height };
    const kept = Math.max(whole, id);

    socket.send(encodePlacements(0x01, me, [spot]));
    socket.send(encodePlacements(0x03, me, [spot]));
    socket.send(
      encodeMerge(me, {
        kept,
        merged: Math.min(whole, id),
        x: corner.x + (Math.min(index + 1, set.cols) * cell.width) / 2,
        y: corner.y + ((row + 1) * cell.height) / 2,
      }),
    );
    whole = kept;
    await new Promise(resolve => setTimeout(resolve, 60));
  }

  await selecting?.joined();

  for (const message of sayAfter) {
    socket.send(JSON.stringify({ type: 'chat', message }));
    await new Promise(resolve => setTimeout(resolve, 300));
  }

  await new Promise(resolve => setTimeout(resolve, 500));
  socket.close();
}

export interface RoomDebug {
  ng: {
    getComponent(el: Element): {
      reaggie: { replica: { room?: { boardWidth: number; boardHeight: number } } };
      tabletop: {
        width: number;
        surface: { view: { scale: number } };
        room: { balance(): number | undefined; helpers(): { state: string; x: number }[] };
      };
    };
  };
}

export const lines = (page: Page) => page.locator('rejiggie-chat');

export async function say(page: Page, text: string) {
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill(text);
  await expect(page.locator('rejiggie-chat button[type=submit]')).toBeEnabled();
  await page.keyboard.press('Enter');
}

export async function layLast(page: Page) {
  await settled(page);

  const [last, left, further] = [
    await pieceAt(page, 'p-3-5'),
    await pieceAt(page, 'p-3-4'),
    await pieceAt(page, 'p-3-3'),
  ];

  const perUnit = await page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('rejiggie-tabletop canvas.j-tabletop')!;
    const { tabletop } = (window as unknown as RoomDebug).ng.getComponent(
      document.querySelector('rejiggie-tabletop')!,
    );

    return tabletop.surface.view.scale * (canvas.getBoundingClientRect().width / canvas.width);
  });

  await page.mouse.move(last.x, last.y);
  await page.mouse.down();
  await page.mouse.move(
    last.x + (2 * left.boardX - further.boardX - last.boardX) * perUnit,
    last.y + (left.boardY - last.boardY) * perUnit,
    { steps: 12 },
  );
  await page.waitForTimeout(250);
  await page.mouse.up();
}

export async function drawNote(page: Page, text: string, from = { x: 500, y: 200 }, to = { x: 760, y: 320 }) {
  await page.getByRole('button', { name: 'Actions', exact: true }).click();
  await page.getByRole('button', { name: 'Add an area' }).click();
  await expect(page.locator('rejiggie-area-draw').getByRole('status')).toBeVisible();
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.up();
  await page.getByRole('textbox', { name: 'Note', exact: true }).fill(text);
  await page.keyboard.press('Escape');
}

export async function chooseAction(page: Page, name: string) {
  await page.getByRole('button', { name: 'Actions', exact: true }).click();
  await page.getByRole('button', { name, exact: true }).click();
}

export async function writePoll(page: Page, question: string, answers: readonly string[]) {
  const dialog = page.getByRole('dialog', { name: 'New poll' });

  await chooseAction(page, 'New poll');
  await dialog.getByRole('textbox', { name: 'Question' }).fill(question);
  await dialog.getByRole('textbox', { name: 'Answers, one on each line' }).fill(answers.join('\n'));
  await dialog.getByRole('button', { name: 'Draw the areas' }).click();
}

export async function drawAnswer(
  page: Page,
  { x, y, width, height } = { x: 450, y: 250, width: 150, height: 150 },
) {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + width, y + height, { steps: 6 });
  await page.mouse.up();
}

export async function startPoll(page: Page, question: string, answers: readonly string[] = ['yes', 'no']) {
  await writePoll(page, question, answers);

  for (const [at, answer] of answers.entries()) {
    await expect(page.locator('rejiggie-area-draw').getByRole('status')).toContainText(`"${answer}"`);
    await drawAnswer(page, { x: 350 + at * 200, y: 250, width: 150, height: 150 });
  }

  await expect(page.getByTestId('poll-question')).toContainText(question);
}

export const tools = (page: Page) => page.getByTestId('host-tools');

export async function openTools(page: Page) {
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Room settings' }).click();
  await expect(tools(page)).toBeVisible();
}
