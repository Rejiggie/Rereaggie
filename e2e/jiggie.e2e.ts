import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { Browser, BrowserContext, Page, expect, test } from '@playwright/test';
import { readRoomSync } from '../src/app/transport/codec.m';
import { newContext } from '../tools/shared/context';
import { pieceAt, settled } from './board';
import { testPicture, waitLongerThere } from './jiggie-server';

const reaggie = process.env['REAGGIE_LOCAL'] ?? '';

test.skip(
  !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(reaggie),
  "Needs a local Reaggie server, set REAGGIE_LOCAL to its origin, and a build that reaches it from the page's own origin.",
);

const shots = 'test-results/pictures';

interface Watched {
  loading: boolean;
  problem?: string;
  transport: string | null;
  pieces: { id: string; x: number; y: number }[];
  replica: Record<string, { x: number; y: number }>;
  group?: { x: number; y: number; ids: number[] };

  reaggieCut: boolean;

  pictures: number;
}

interface Dropped {
  gid: number;
  x: number;
  y: number;
}

interface Kind {
  fields?: Record<string, string>;
  sites?: [number, number][];
  bags?: { id: number; pieces: number[]; hiddenUntil?: number }[];
  pictures?: number;

  grids?: [number, number][];
}

async function createRoom({
  fields: own = {},
  sites,
  bags,
  pictures = 1,
  grids = Array.from({ length: pictures }, () => [6, 4]),
}: Kind = {}): Promise<string> {
  const [width, height] = [800, 450];
  const counts = grids.map(([cols, rows]) => sites?.length ?? cols * rows);
  const form = new FormData();
  const fields: Record<string, string> = {
    size: Array.from({ length: pictures }, () => `${width},${height}`).join(';'),
    pieces: String(counts.reduce((sum, count) => sum + count, 0)),
    name: `k-side-${Date.now().toString(36)}`,
    rotation: 'no',
    listable: 'no',
    autism: '2',
    square: 'no',
    edges: 'joined',
    preview: 'show',
    tabSize: '0.1',
    jitter: '0.04',
    cornerJitter: '0.008',
    ...own,
  };
  const layouts = grids.map(([cols, rows], index) => ({
    bags: (bags ?? [{ id: 0, pieces: Array.from({ length: counts[index] }, (_, i) => i) }]).map(bag => ({
      name: `Bag ${bag.id}`,
      color: '#ffffff',
      presolved: false,
      ...bag,
    })),
    ...(sites
      ? { voronoiConfig: { total: counts[index], edges: [], seed: 4242, sites } }
      : { setConfig: { cols, rows } }),
    positions: Array.from({ length: counts[index] }, (_, i) => [
      300 + ((i % cols) * 3900) / cols,
      300 + (Math.floor(i / cols) * 2240) / rows + index * 2300,
    ]),
  }));

  for (let index = 0; index < pictures; index++)
    form.append(
      'files',
      new Blob([new Uint8Array(testPicture(width, height))], { type: 'image/png' }),
      `k-${index}.png`,
    );

  form.append('layouts', JSON.stringify(layouts));

  for (const [key, value] of Object.entries(fields)) form.append(key, value);

  const answer = (await (
    await fetch(`${reaggie}/api/create-room`, { method: 'POST', body: form, headers: { 'x-asnum': '64512' } })
  ).json()) as { id?: string; secret?: string; error?: unknown };

  expect(answer.error).toBeUndefined();
  secrets.set(answer.id ?? '', answer.secret ?? '');

  return answer.id ?? '';
}

const secrets = new Map<string, string>();

const opened: BrowserContext[] = [];

test.afterEach(async () => {
  await Promise.all(opened.splice(0).map(context => context.close()));
});

async function localOnly(browser: Browser, own: string, seen: string[]): Promise<BrowserContext> {
  const allowed = new Set([new URL(own).host, new URL(reaggie).host]);
  const context = await newContext(browser, {
    viewport: { width: 1200, height: 760 },
    serviceWorkers: 'block',
  });

  opened.push(context);

  await context.route('**/*', route => {
    const url = new URL(route.request().url());

    seen.push(url.href);

    return allowed.has(url.host) ? route.fallback() : route.abort();
  });
  await context.routeWebSocket(
    url => {
      seen.push(url.href);

      return !allowed.has(url.host);
    },
    socket => socket.close({ code: 1008 }),
  );

  return context;
}

async function joinReaggie(page: Page, room: string) {
  await waitLongerThere(page);
  await page.goto(`${reaggie}/${room}/`, { waitUntil: 'domcontentloaded' });
  await page.getByPlaceholder('Enter your name here').fill('k-side');
  await page.getByRole('button', { name: 'Join the room' }).click();
  await page.waitForTimeout(5000);
  await page
    .getByText('×', { exact: true })
    .click({ timeout: 3000 })
    .catch(() => undefined);
}

async function joinRejiggie(page: Page, room: string) {
  await page.goto(`./#/${room}`);
  await page.locator('rejiggie-tabletop canvas').first().waitFor();
  await expect.poll(async () => (await watched(page)).loading, { timeout: 30_000 }).toBe(false);
}

function watched(page: Page, gid = -1): Promise<Watched> {
  return page.evaluate(wanted => {
    interface Replica {
      snapshot(sequence: number): { pieces: { id: string; x: number; y: number }[] };
      cuts: readonly unknown[];
      _groups: Map<number, { x: number; y: number; ids: number[] }>;
    }
    const debug = window as unknown as {
      ng: {
        getComponent(el: Element): {
          tabletop: {
            loading(): unknown;
            pieces: { id: string; x: number; y: number }[];
            cuts: readonly unknown[];
            surface: { pictureArrivals: number };
          };
          reaggie: { problem(): string | undefined; replica: Replica };
          room: { transport(): string | null };
        };
      };
    };
    const jiggie = debug.ng.getComponent(document.querySelector('ng-component')!);
    const replica = jiggie.reaggie.replica;
    const group = replica._groups.get(wanted);

    return {
      loading: !!jiggie.tabletop.loading(),
      problem: jiggie.reaggie.problem(),
      transport: jiggie.room.transport(),
      pieces: jiggie.tabletop.pieces.map(({ id, x, y }) => ({ id, x, y })),
      replica: Object.fromEntries(replica.snapshot(0).pieces.map(({ id, x, y }) => [id, { x, y }])),
      group: group && { x: group.x, y: group.y, ids: [...group.ids] },
      reaggieCut: !!replica.cuts.length && jiggie.tabletop.cuts[0] === replica.cuts[0],
      pictures: jiggie.tabletop.surface.pictureArrivals,
    };
  }, gid);
}

function expectInStep(board: Watched) {
  expect(board.pieces.length).toBe(Object.keys(board.replica).length);

  for (const piece of board.pieces) {
    expect(piece.x).toBeCloseTo(board.replica[piece.id].x, 6);
    expect(piece.y).toBeCloseTo(board.replica[piece.id].y, 6);
  }
}

async function dragAGroup(page: Page, drops: Dropped[]): Promise<Dropped> {
  const box = (await page.locator('canvas').first().boundingBox())!;

  for (let row = 1; row < 10; row++) {
    for (let col = 1; col < 14; col++) {
      const x = box.x + (box.width * col) / 14;
      const y = box.y + (box.height * row) / 10;
      const before = drops.length;

      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + 70, y + 45, { steps: 6 });
      await page.mouse.up();
      await page.waitForTimeout(250);

      if (drops.length > before) return drops[drops.length - 1];
    }
  }

  throw new Error("No drag on Reaggie's page carried a group");
}

test('a local Reaggie room watched in Rejiggie shows its pieces and follows its moves', async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(180_000);
  mkdirSync(shots, { recursive: true });

  const seen: string[] = [];
  const room = await createRoom();
  const ours = await (await localOnly(browser, baseURL!, seen)).newPage();
  const theirs = await (await localOnly(browser, baseURL!, seen)).newPage();
  const drops: Dropped[] = [];
  const pictureAnswers: number[] = [];

  ours.on('response', response => {
    if (new URL(response.url()).pathname.startsWith('/assets/pictures/'))
      pictureAnswers.push(response.status());
  });

  theirs.on('websocket', socket =>
    socket.on('framesent', ({ payload }) => {
      if (typeof payload === 'string' || payload[0] !== 0x03 || payload.length < 13) return;

      drops.push({ gid: payload.readUInt16LE(3), x: payload.readFloatLE(5), y: payload.readFloatLE(9) });
    }),
  );

  await ours.goto(`./#/${room}`);
  await ours.locator('rejiggie-tabletop canvas').waitFor();
  await expect.poll(async () => (await watched(ours)).loading, { timeout: 30_000 }).toBe(false);

  const first = await watched(ours);

  expect(first.problem).toBeUndefined();
  expect(first.pieces).toHaveLength(24);
  expectInStep(first);
  expect(first.reaggieCut).toBe(true);
  await expect.poll(async () => (await watched(ours)).pictures, { timeout: 15_000 }).toBeGreaterThan(0);
  expect(pictureAnswers).toContain(200);

  await joinReaggie(theirs, room);
  await ours.mouse.move(600, 380);

  for (let tick = 0; tick < 8; tick++) await ours.mouse.wheel(0, -100);

  await settled(ours);
  await ours.screenshot({ path: join(shots, 'side-1-rejiggie.png') });
  await theirs.screenshot({ path: join(shots, 'side-1-reaggie.png') });

  const drop = await dragAGroup(theirs, drops);

  await expect
    .poll(async () => (await watched(ours, drop.gid)).group, { timeout: 10_000 })
    .toMatchObject({ x: drop.x, y: drop.y });
  expectInStep(await watched(ours, drop.gid));

  await ours.waitForTimeout(1500);
  await ours.screenshot({ path: join(shots, 'side-2-rejiggie.png') });
  await theirs.screenshot({ path: join(shots, 'side-2-reaggie.png') });

  await ours.evaluate(() => {
    const debug = window as unknown as {
      ng: { getComponent(el: Element): { reaggie: { _socket?: WebSocket } } };
    };

    const socket = debug.ng.getComponent(document.querySelector('ng-component')!).reaggie._socket!;
    const closed = socket.onclose!;

    socket.onclose = null;
    socket.close();
    closed.call(socket, new CloseEvent('close', { code: 1006 }));
  });
  await expect(ours.getByText('Connection lost.')).toBeVisible();
  expect((await watched(ours)).transport).toBe('local');
  await expect.poll(async () => (await watched(ours)).transport, { timeout: 30_000 }).toBe('outside');

  const back = await watched(ours, drop.gid);

  expect(back.problem).toBeUndefined();
  expect(back.pieces).toHaveLength(24);
  expectInStep(back);
  expect(back.reaggieCut).toBe(true);
  expect(back.group).toMatchObject({ x: drop.x, y: drop.y });
  await expect(ours.getByText('Connection lost.')).toBeHidden();

  const outside = seen.filter(address => {
    const { host } = new URL(address);

    return host !== new URL(baseURL!).host && host !== new URL(reaggie).host;
  });

  expect(seen.some(address => address.includes('jiggie.fun'))).toBe(false);
  test.info().annotations.push({ type: 'blocked', description: [...new Set(outside)].join(' ') || 'none' });
});

test('a room that does not exist says so', async ({ browser, baseURL }) => {
  const seen: string[] = [];
  const page = await (await localOnly(browser, baseURL!, seen)).newPage();

  await page.goto('./#/nosuchroom0');
  await expect(page.getByText("Can't open this room")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('rejiggie-tabletop')).toBeHidden();
});

interface ServerGroup {
  id: number;
  ids: number[];
  indices: number[];
  set: number;
  x: number;
  y: number;
  rot?: number;
  f?: boolean;
  locked?: boolean;
  selected?: number | false;
  dragged?: number | false;
}

interface RawClient {
  id: number;

  groups: ServerGroup[];
  send(frame: Buffer): void;
  say(message: string): void;
  close(): void;
}

async function onServer(room: string): Promise<ServerGroup[]> {
  const client = await rawClient(room);

  client.close();

  return client.groups;
}

async function rawClient(room: string): Promise<RawClient> {
  const socket = new WebSocket(`${reaggie.replace(/^http/, 'ws')}/ws`);
  let id = -1;
  let groups: ServerGroup[] = [];

  socket.binaryType = 'arraybuffer';
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('The local Reaggie room did not answer')), 8000);

    socket.onopen = () =>
      socket.send(
        JSON.stringify({
          type: 'user',
          name: 'k-merge',
          color: '#46baff',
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

        if (view.getUint8(0) === 0x70) groups = readRoomSync(view)?.groups ?? [];

        return;
      }

      const message = JSON.parse(event.data) as {
        type: string;
        id?: number;
        room?: { groups: ServerGroup[] };
      };

      if (message.type === 'me') id = Number(message.id);

      if (message.type === 'room') groups = message.room?.groups ?? [];

      if (message.type === 'ready') {
        clearTimeout(timer);
        resolve();
      }
    };
  });

  return {
    id,
    groups,
    send: frame => socket.send(new Uint8Array(frame)),
    say: message => socket.send(JSON.stringify({ type: 'chat', message })),
    close: () => socket.close(),
  };
}

function frameOf(opcode: number, id: number, fields: ['u16' | 'f32', number][]): Buffer {
  const frame = Buffer.alloc(3 + fields.reduce((size, [kind]) => size + (kind === 'u16' ? 2 : 4), 0));
  let at = 3;

  frame.writeUInt8(opcode, 0);
  frame.writeUInt16LE(id, 1);

  for (const [kind, value] of fields) {
    if (kind === 'u16') frame.writeUInt16LE(value, at);
    else frame.writeFloatLE(value, at);

    at += kind === 'u16' ? 2 : 4;
  }

  return frame;
}

test('a merge in the room joins the two pieces in Rejiggie as in Reaggie', async ({ browser, baseURL }) => {
  test.setTimeout(120_000);
  mkdirSync(shots, { recursive: true });

  const seen: string[] = [];
  const room = await createRoom();
  const ours = await (await localOnly(browser, baseURL!, seen)).newPage();
  const theirs = await (await localOnly(browser, baseURL!, seen)).newPage();

  await ours.goto(`./#/${room}`);
  await ours.locator('rejiggie-tabletop canvas').waitFor();
  await expect.poll(async () => (await watched(ours)).loading, { timeout: 30_000 }).toBe(false);
  await waitLongerThere(theirs);
  await theirs.goto(`${reaggie}/${room}/`, { waitUntil: 'domcontentloaded' });
  await theirs.getByPlaceholder('Enter your name here').fill('k-side');
  await theirs.getByRole('button', { name: 'Join the room' }).click();
  await theirs.waitForTimeout(4000);

  const cells = (indices: number[]) =>
    ours.evaluate(wanted => {
      interface Group {
        id: number;
        x: number;
        y: number;
        indices: number[];
        ids: number[];
      }
      const debug = window as unknown as {
        ng: {
          getComponent(el: Element): {
            reaggie: {
              replica: {
                _groups: Map<number, Group>;
                _slots: { id: string; w: number }[][];
                _room: { sets: { width: number; cols: number }[] };
              };
            };
            tabletop: { pieces: { id: string; x: number; y: number }[] };
          };
        };
      };
      const jiggie = debug.ng.getComponent(document.querySelector('ng-component')!);
      const replica = jiggie.reaggie.replica;
      const groups = [...new Set(replica._groups.values())];

      return {
        groups: wanted.map(index => {
          const group = groups.find(candidate => candidate.indices.includes(index))!;

          return { id: group.id, x: group.x, y: group.y, cells: group.indices.length, ids: [...group.ids] };
        }),
        pieces: wanted.map(index =>
          jiggie.tabletop.pieces.find(piece => piece.id === replica._slots[0][index].id)!,
        ),
        boardCell: replica._slots[0][0].w,
        roomCell: replica._room.sets[0].width / replica._room.sets[0].cols,
      };
    }, indices);

  const before = await cells([7, 8]);
  const [left, right] = before.groups;

  expect(left.cells).toBe(1);
  expect(right.cells).toBe(1);

  const client = await rawClient(room);
  const target = { x: left.x + before.roomCell, y: left.y };
  const kept = Math.max(left.id, right.id);
  const merged = Math.min(left.id, right.id);

  client.send(
    frameOf(0x01, client.id, [
      ['u16', right.id],
      ['f32', right.x],
      ['f32', right.y],
    ]),
  );
  client.send(
    frameOf(0x02, client.id, [
      ['u16', right.id],
      ['f32', target.x],
      ['f32', target.y],
    ]),
  );
  client.send(
    frameOf(0x03, client.id, [
      ['u16', right.id],
      ['f32', target.x],
      ['f32', target.y],
    ]),
  );
  client.send(
    frameOf(0x06, client.id, [
      ['u16', kept],
      ['u16', merged],
      ['f32', left.x + before.roomCell / 2],
      ['f32', left.y],
    ]),
  );

  await expect.poll(async () => (await cells([7, 8])).groups[0].cells, { timeout: 10_000 }).toBe(2);

  await settled(ours);

  const after = await cells([7, 8]);

  expect(after.groups[0].id).toBe(kept);
  expect(await pointsOf(ours, client.id)).toBe(1);
  expect(after.groups[1].id).toBe(kept);
  expect(after.groups[0].ids).toContain(merged);
  expect(after.pieces[1].x - after.pieces[0].x).toBeCloseTo(after.boardCell, 6);
  expect(after.pieces[1].y).toBeCloseTo(after.pieces[0].y, 6);
  expectInStep(await watched(ours));

  await ours.mouse.move(600, 380);

  for (let tick = 0; tick < 8; tick++) await ours.mouse.wheel(0, -100);

  await settled(ours);
  await theirs.waitForTimeout(1500);
  await theirs
    .getByText('×', { exact: true })
    .click({ timeout: 3000 })
    .catch(() => undefined);
  await theirs.waitForTimeout(500);
  await ours.screenshot({ path: join(shots, 'merge-rejiggie.png') });
  await theirs.screenshot({ path: join(shots, 'merge-reaggie.png') });
  client.close();
});

async function dragPiece(page: Page, id: string, to: { x: number; y: number }, letGo = true) {
  const from = await pieceAt(page, id);

  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 6 });
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.waitForTimeout(250);

  if (letGo) await page.mouse.up();
}

function pointsOf(page: Page, id: number): Promise<number> {
  return page.evaluate(user => {
    const debug = window as unknown as {
      ng: {
        getComponent(el: Element): { tabletop: { room: { scores(): ReadonlyMap<string, number> } } };
      };
    };
    const { room } = debug.ng.getComponent(document.querySelector('rejiggie-tabletop')!).tabletop;

    return room.scores().get(`r${user}`) ?? 0;
  }, id);
}

function ownId(page: Page): Promise<number> {
  return page.evaluate(() => {
    const debug = window as unknown as {
      ng: { getComponent(el: Element): { reaggie: { me: number } } };
    };

    return debug.ng.getComponent(document.querySelector('ng-component')!).reaggie.me;
  });
}

function frameCounts(page: Page): Record<number, Buffer[]> {
  const frames: Record<number, Buffer[]> = {};

  page.on('websocket', socket =>
    socket.on('framereceived', ({ payload }) => {
      if (typeof payload !== 'string') (frames[payload[0]] ??= []).push(payload);
    }),
  );

  return frames;
}

const groupWith = (groups: ServerGroup[], index: number) =>
  groups.find(group => group.set === 0 && group.indices.includes(index))!;

async function expectAsOnServer(page: Page, room: string) {
  const groups = await onServer(room);
  const ours = await page.evaluate(() => {
    const debug = window as unknown as {
      ng: { getComponent(el: Element): { reaggie: { replica: { groups(): ServerGroup[] } } } };
    };

    return debug.ng
      .getComponent(document.querySelector('ng-component')!)
      .reaggie.replica.groups()
      .map(({ id, x, y, rot, f, locked, indices }) => ({ id, x, y, rot, f, locked, indices }));
  });
  const shape = (group: ServerGroup) => ({
    id: group.id,
    x: Math.round(group.x * 10) / 10,
    y: Math.round(group.y * 10) / 10,
    rot: group.rot ?? 0,
    f: !!group.f,
    locked: !!group.locked,
    indices: [...group.indices].sort((a, b) => a - b),
  });
  const byId = (a: { id: number }, b: { id: number }) => a.id - b.id;

  expect(ours.map(group => shape(group as ServerGroup)).sort(byId)).toEqual(groups.map(shape).sort(byId));
}

test('a player in Rejiggie moves, joins and locks pieces, and Reaggie follows; and the other way round', async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(180_000);
  mkdirSync(shots, { recursive: true });

  const seen: string[] = [];
  const room = await createRoom();
  const ours = await (await localOnly(browser, baseURL!, seen)).newPage();
  const theirs = await (await localOnly(browser, baseURL!, seen)).newPage();
  const heard = frameCounts(theirs);
  const drops: Dropped[] = [];

  theirs.on('websocket', socket =>
    socket.on('framesent', ({ payload }) => {
      if (typeof payload === 'string' || payload[0] !== 0x03 || payload.length < 13) return;

      drops.push({ gid: payload.readUInt16LE(3), x: payload.readFloatLE(5), y: payload.readFloatLE(9) });
    }),
  );

  await Promise.all([joinRejiggie(ours, room), joinReaggie(theirs, room)]);
  await settled(ours);

  const start = await pieceAt(ours, 'p-0-0');

  await dragPiece(ours, 'p-0-0', { x: start.x + 30, y: start.y + 20 });
  await settled(ours);
  await expect.poll(() => heard[0x03]?.length ?? 0).toBe(1);
  expect(heard[0x01]).toHaveLength(1);
  expect(heard[0x02].length).toBeGreaterThan(0);
  await expectAsOnServer(ours, room);

  const [left, right] = [await pieceAt(ours, 'p-1-1'), await pieceAt(ours, 'p-1-2')];
  const cell = await ours.evaluate(() => {
    const debug = window as unknown as {
      ng: {
        getComponent(el: Element): {
          tabletop: {
            pieces: { id: string; w: number }[];
            surface: { view: { scale: number }; pictureArrivals: number };
          };
        };
      };
    };
    const { tabletop } = debug.ng.getComponent(document.querySelector('rejiggie-tabletop')!);

    return tabletop.pieces[0].w * tabletop.surface.view.scale;
  });

  await dragPiece(ours, 'p-1-2', { x: left.x + cell + 2, y: left.y + 1 });
  expect(right.x).toBeGreaterThan(left.x + cell + 10);
  await settled(ours);
  await expect.poll(() => heard[0x06]?.length ?? 0).toBe(1);

  const merged = groupWith(await onServer(room), 7);

  expect(merged.indices).toHaveLength(2);
  expect(merged.indices).toContain(8);
  expect(await pointsOf(ours, await ownId(ours))).toBe(1);
  await expectAsOnServer(ours, room);
  expectInStep(await watched(ours));
  await theirs.waitForTimeout(500);
  await ours.screenshot({ path: join(shots, 'play-1-joined-rejiggie.png') });
  await theirs.screenshot({ path: join(shots, 'play-1-joined-reaggie.png') });

  const drop = await dragAGroup(theirs, drops);

  await expect
    .poll(async () => (await watched(ours, drop.gid)).group, { timeout: 10_000 })
    .toMatchObject({ x: drop.x, y: drop.y });
  await expectAsOnServer(ours, room);

  const setLock = (locked: boolean) =>
    ours.evaluate(lock => {
      const debug = window as unknown as {
        ng: {
          getComponent(el: Element): {
            tabletop: { room: { lock(ids: string[]): void; unlock(ids: string[]): void } };
          };
        };
      };
      const { room: facade } = debug.ng.getComponent(document.querySelector('rejiggie-tabletop')!).tabletop;

      if (lock) facade.lock(['p-1-1']);
      else facade.unlock(['p-1-1']);
    }, locked);

  await setLock(true);
  await expect.poll(() => heard[0x08]?.length ?? 0).toBe(1);
  expect(groupWith(await onServer(room), 7).locked).toBe(true);
  await setLock(false);
  await expect.poll(() => heard[0x09]?.length ?? 0).toBe(1);
  await expectAsOnServer(ours, room);

  expect(heard[0x70]?.length ?? 0).toBeLessThanOrEqual(1);
  expect(seen.some(address => address.includes('jiggie.fun'))).toBe(false);
});

test('a dragged piece lies on top until it is dropped, for a page that came in mid-drag too', async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(120_000);

  const seen: string[] = [];
  const room = await createRoom();
  const client = await rawClient(room);
  const held = groupWith(client.groups, 0);
  const target = groupWith(client.groups, 9);
  const at = (opcode: number, x: number, y: number) =>
    client.send(
      frameOf(opcode, client.id, [
        ['u16', held.id],
        ['f32', x],
        ['f32', y],
      ]),
    );
  const topmost = (page: Page) =>
    page.evaluate(() => {
      const debug = window as unknown as {
        ng: { getComponent(el: Element): { tabletop: { pieces: { id: string }[] } } };
      };

      return debug.ng.getComponent(document.querySelector('rejiggie-tabletop')!).tabletop.pieces.at(-1)!.id;
    });

  at(0x01, held.x, held.y);

  const ours = await (await localOnly(browser, baseURL!, seen)).newPage();
  const theirs = await (await localOnly(browser, baseURL!, seen)).newPage();

  await Promise.all([joinRejiggie(ours, room), joinReaggie(theirs, room)]);

  at(0x02, target.x + 60, target.y + 40);
  await expect.poll(async () => (await watched(ours, held.id)).group?.x ?? 0).toBeCloseTo(target.x + 60, 0);
  await expect.poll(() => topmost(ours)).toBe('p-0-0');

  await ours.evaluate(() => {
    const debug = window as unknown as {
      ng: { getComponent(el: Element): { reaggie: { tellState(): void } } };
    };

    debug.ng.getComponent(document.querySelector('ng-component')!).reaggie.tellState();
  });
  await ours.waitForTimeout(300);
  expect(await topmost(ours)).toBe('p-0-0');
  await ours.screenshot({ path: join(shots, 'dragged-rejiggie.png') });
  await theirs.waitForTimeout(3000);
  await theirs.screenshot({ path: join(shots, 'dragged-reaggie.png') });

  at(0x03, target.x + 60, target.y + 40);
  await expectAsOnServer(ours, room);
  client.close();
});

const sites = Array.from({ length: 24 }, (_, index): [number, number] => [
  ((index % 6) + 0.3 + 0.4 * ((index * 7) % 10) * 0.1) * (800 / 6),
  (Math.floor(index / 6) + 0.3 + 0.4 * ((index * 3) % 10) * 0.1) * (450 / 4),
]);

for (const { name, kind } of [
  { name: 'turning', kind: { fields: { rotation: 'yes' } } },
  { name: 'double-sided', kind: { fields: { flipping: 'yes' }, pictures: 2 } },
  { name: 'voronoi', kind: { sites } },
  {
    name: 'hidden',
    kind: {
      bags: [
        { id: 0, pieces: [0, 1] },
        { id: 1, pieces: Array.from({ length: 22 }, (_, i) => i + 2), hiddenUntil: 0 },
      ],
    },
  },
  { name: 'censored', kind: { fields: { censor: '[0,1,2,3]' } } },
  { name: 'rotting', kind: { fields: { rotting: 'yes' } } },
  {
    name: 'mixed',
    kind: {
      fields: { mixsets: 'yes' },
      pictures: 2,
      grids: [
        [6, 4],
        [3, 2],
      ],
    },
  },
] satisfies { name: string; kind: Kind }[]) {
  test(`a ${name} room is shown and played as in Reaggie`, async ({ browser, baseURL }) => {
    test.setTimeout(120_000);
    mkdirSync(shots, { recursive: true });

    const seen: string[] = [];
    const room = await createRoom(kind);
    const ours = await (await localOnly(browser, baseURL!, seen)).newPage();
    const theirs = await (await localOnly(browser, baseURL!, seen)).newPage();
    const heard = frameCounts(theirs);

    await Promise.all([joinRejiggie(ours, room), joinReaggie(theirs, room)]);

    const board = await watched(ours);

    expect(board.problem).toBeUndefined();
    expectInStep(board);
    await settled(ours);

    if (name === 'turning' || name === 'double-sided') {
      const before = groupWith(await onServer(room), 7);

      const face = (turn: boolean) =>
        ours.evaluate(quarter => {
          const debug = window as unknown as {
            ng: {
              getComponent(el: Element): {
                tabletop: {
                  pieces: { id: string; x: number; y: number; w: number; h: number }[];
                  turnAt(x: number, y: number, quarters: number): boolean;
                  flipAt(x: number, y: number): boolean;
                };
              };
            };
          };
          const { tabletop } = debug.ng.getComponent(document.querySelector('rejiggie-tabletop')!);
          const piece = tabletop.pieces.find(({ id }) => id === 'p-1-1')!;
          const [x, y] = [piece.x + piece.w / 2, piece.y + piece.h / 2];

          return quarter ? tabletop.turnAt(x, y, 1) : tabletop.flipAt(x, y);
        }, turn);

      expect(await face(name === 'turning')).toBe(true);
      await expect.poll(() => heard[name === 'turning' ? 0x07 : 0x0f]?.length ?? 0).toBe(1);

      const group = groupWith(await onServer(room), 7);

      if (name === 'turning') expect(group.rot ?? 0).toBe(((before.rot ?? 0) + 1) % 4);
      else expect(!!group.f).toBe(!before.f);

      const client = await rawClient(room);
      const other = groupWith(client.groups, 8);
      const frame = Buffer.alloc(name === 'turning' ? 6 : 14);

      frame.writeUInt8(name === 'turning' ? 0x07 : 0x0f, 0);
      frame.writeUInt16LE(client.id, 1);
      frame.writeUInt16LE(other.id, 3);
      frame.writeUInt8(name === 'turning' ? ((other.rot ?? 0) + 3) % 4 : other.f ? 0 : 1, 5);
      client.send(frame);
      await ours.waitForTimeout(500);
      client.close();

      const after = groupWith(await onServer(room), 8);

      if (name === 'turning') expect(after.rot ?? 0).toBe(((other.rot ?? 0) + 3) % 4);
      else expect(!!after.f).toBe(!other.f);

      await expectAsOnServer(ours, room);
    }

    if (name === 'hidden') {
      const [left, right] = [await pieceAt(ours, 'p-0-0'), await pieceAt(ours, 'p-0-1')];

      expect(right.x).toBeGreaterThan(left.x);

      const client = await rawClient(room);
      const [a, b] = [groupWith(client.groups, 0), groupWith(client.groups, 1)];

      client.send(
        frameOf(0x06, client.id, [
          ['u16', a.id],
          ['u16', b.id],
          ['f32', a.x],
          ['f32', a.y],
        ]),
      );
      await expect
        .poll(async () => (await onServer(room)).every(group => group.x < 0xdead0000), { timeout: 10_000 })
        .toBe(true);
      client.close();
      await expectAsOnServer(ours, room);
    }

    if (name === 'voronoi' || name === 'mixed') {
      const id = name === 'mixed' ? 'p2-0-1' : 'p-0-3';
      const from = await pieceAt(ours, id);
      const before = await onServer(room);

      await dragPiece(ours, id, { x: from.x + 40, y: from.y + 30 });
      await expect.poll(async () => JSON.stringify(await onServer(room))).not.toBe(JSON.stringify(before));
      await expectAsOnServer(ours, room);
      await expect.poll(() => heard[0x03]?.length ?? 0, { timeout: 45_000 }).toBe(1);
    }

    await settled(ours);
    await theirs.waitForTimeout(1200);
    await ours.screenshot({ path: join(shots, `kind-${name}-rejiggie.png`) });
    await theirs.screenshot({ path: join(shots, `kind-${name}-reaggie.png`) });
    expect(heard[0x70]?.length ?? 0).toBeLessThanOrEqual(1);
  });
}

test("the server's answer to a mistake puts the board right without building it anew, and leaves a drag in hand", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(120_000);

  const seen: string[] = [];
  const room = await createRoom();
  const ours = await (await localOnly(browser, baseURL!, seen)).newPage();
  const heard = frameCounts(ours);

  await joinRejiggie(ours, room);
  await settled(ours);

  const scorer = await rawClient(room);
  const [left, right] = [groupWith(scorer.groups, 7), groupWith(scorer.groups, 8)];

  scorer.send(
    frameOf(0x06, scorer.id, [
      ['u16', left.id],
      ['u16', right.id],
      ['f32', left.x],
      ['f32', left.y],
    ]),
  );
  await expect.poll(() => pointsOf(ours, scorer.id)).toBe(1);

  const start = await pieceAt(ours, 'p-0-0');

  await dragPiece(ours, 'p-0-0', { x: start.x + 30, y: start.y + 20 }, false);

  const before = heard[0x70]?.length ?? 0;
  const mark = () =>
    ours.evaluate(() => {
      const debug = window as unknown as {
        ng: {
          getComponent(el: Element): {
            tabletop: { pieces: { id: string; marked?: boolean }[] };
            reaggie: { me: number; send(frame: ArrayBuffer): void };
          };
        };
      };
      const { tabletop } = debug.ng.getComponent(document.querySelector('rejiggie-tabletop')!);
      const { reaggie } = debug.ng.getComponent(document.querySelector('ng-component')!);
      const frame = new DataView(new ArrayBuffer(5));

      for (const piece of tabletop.pieces) piece.marked = true;

      frame.setUint8(0, 0x04);
      frame.setUint16(1, reaggie.me, true);
      frame.setUint16(3, 60_000, true);
      reaggie.send(frame.buffer);
    });

  await mark();
  await expect.poll(() => heard[0x70]?.length ?? 0).toBe(before + 1);

  const kept = await ours.evaluate(() => {
    const debug = window as unknown as {
      ng: { getComponent(el: Element): { tabletop: { pieces: { marked?: boolean }[] } } };
    };

    return debug.ng
      .getComponent(document.querySelector('rejiggie-tabletop')!)
      .tabletop.pieces.every(piece => piece.marked);
  });

  expect(kept).toBe(true);
  expect(await pointsOf(ours, scorer.id)).toBe(1);
  scorer.close();

  const other = await rawClient(room);

  other.say('still here');
  await expect(ours.getByText('still here').first()).toBeVisible();
  other.close();

  await ours.mouse.move(start.x + 60, start.y + 40, { steps: 4 });
  await ours.waitForTimeout(250);
  await ours.mouse.up();
  await settled(ours);

  const end = await pieceAt(ours, 'p-0-0');

  expect(end.x - start.x).toBeCloseTo(60, -1);
  await expect.poll(async () => groupWith(await onServer(room), 0).dragged ?? false).toBe(false);
  await expectAsOnServer(ours, room);
});

test('in a sticky room a third piece goes back where it lay', async ({ browser, baseURL }) => {
  test.setTimeout(120_000);

  const room = await createRoom({ fields: { sticky: 'yes' } });
  const ours = await (await localOnly(browser, baseURL!, [])).newPage();

  await joinRejiggie(ours, room);
  await settled(ours);

  const lay = await pieceAt(ours, 'p-0-2');

  for (const id of ['p-0-0', 'p-0-1', 'p-0-2']) {
    const from = await pieceAt(ours, id);

    await dragPiece(ours, id, { x: from.x + 12, y: from.y + 14 });
    await settled(ours);
  }

  const back = await pieceAt(ours, 'p-0-2');

  expect(back.x).toBeCloseTo(lay.x, 0);
  expect(back.y).toBeCloseTo(lay.y, 0);
  await expectAsOnServer(ours, room);
});

test('a host has the loose pieces put back where they began', async ({ browser, baseURL }) => {
  test.setTimeout(120_000);

  const room = await createRoom();
  const context = await localOnly(browser, baseURL!, []);
  const ours = await context.newPage();

  await context.addInitScript(
    held => localStorage.setItem('rejiggie-reaggie-secrets', held),
    JSON.stringify({ [room]: secrets.get(room) }),
  );
  await joinRejiggie(ours, room);
  await settled(ours);

  const began = groupWith(await onServer(room), 0);
  const from = await pieceAt(ours, 'p-0-0');

  await dragPiece(ours, 'p-0-0', { x: from.x + 14, y: from.y + 16 });
  await expect.poll(async () => groupWith(await onServer(room), 0).x).not.toBeCloseTo(began.x, 0);

  await ours.evaluate(() => {
    const debug = window as unknown as {
      ng: { getComponent(el: Element): { reaggie: { send(message: object): void } } };
    };

    debug.ng.getComponent(document.querySelector('ng-component')!).reaggie.send({ type: 'cleanup_layout' });
  });

  await expect.poll(async () => groupWith(await onServer(room), 0).x).toBeCloseTo(began.x, 0);
  await settled(ours);
  await expectAsOnServer(ours, room);
});

test('a jiggie room without its board in view loads no picture, and catches up once it is back', async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(90_000);

  const seen: string[] = [];
  const room = await createRoom();
  const ours = await (await localOnly(browser, baseURL!, seen)).newPage();
  const showBoard = (shown: boolean) =>
    ours.evaluate(board => {
      const debug = window as unknown as {
        ng: { getComponent(el: Element): { layout: { showBoard(board: boolean): void } } };
      };

      debug.ng.getComponent(document.querySelector('rejiggie-room-panels')!).layout.showBoard(board);
    }, shown);
  const picturesAsked = () => seen.filter(address => address.includes('/assets/pictures/'));

  await joinRejiggie(ours, room);
  await settled(ours);
  expect(picturesAsked().length).toBeGreaterThan(0);

  await showBoard(false);
  await ours.waitForTimeout(700);
  seen.length = 0;
  await ours.reload();
  await ours.locator('rejiggie-roster').waitFor({ timeout: 20_000 });
  await expect.poll(async () => (await watched(ours)).pieces.length, { timeout: 30_000 }).toBe(24);
  await expect.poll(async () => (await watched(ours)).loading, { timeout: 10_000 }).toBe(false);

  const client = await rawClient(room);
  const group = groupWith(client.groups, 0);
  const placed: ['u16' | 'f32', number][] = [
    ['u16', group.id],
    ['f32', group.x + 40],
    ['f32', group.y + 30],
  ];

  client.send(frameOf(0x01, client.id, placed));
  client.send(frameOf(0x03, client.id, placed));
  await expect.poll(async () => groupWith(await onServer(room), 0).x).toBeCloseTo(group.x + 40, 0);
  client.close();
  await ours.waitForTimeout(2_000);
  expect(picturesAsked()).toEqual([]);

  await showBoard(true);
  await expect.poll(async () => (await watched(ours)).pictures, { timeout: 20_000 }).toBeGreaterThan(0);
  expect(picturesAsked().length).toBeGreaterThan(0);
  await settled(ours);
  await expectAsOnServer(ours, room);
});
