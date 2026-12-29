import type { Browser, Page } from '@playwright/test';
import type { Dice } from './dice.ts';
import { seatIn, type Seat } from './browser.ts';
import { install, type Laid, type PageLog, type PageParts, type Seen, type Standing } from './in-page.ts';
import type { Way } from './stage.ts';
import { type Doing, type Lump, Told } from './told.ts';

export interface Act {
  kind: string;
  laid?: Laid[];
  line?: string;
}

export type Heard = Partial<Omit<Doing, 'kind'>> & {
  at: number;
  kind: Doing['kind'] | 'open' | 'ready' | 'room' | 'corrected' | 'closed';
  by: 'room' | 'page';
  connection: number;
  text?: string;
};

export interface Player {
  readonly name: string;
  readonly isOurs: boolean;
  readonly way: Way;
  readonly page: Page;
  readonly problems: string[];
  act(dice: Dice): Promise<Act>;
  reload(): Promise<void>;
  isSettled(): Promise<boolean>;
}

export class OurPlayer implements Player {
  readonly isOurs = true;
  readonly name: string;
  readonly way: Way;
  readonly page: Page;
  readonly problems: string[];
  readonly heard: Heard[] = [];
  private readonly _room: string;
  private _lines = 0;

  private constructor(name: string, way: Way, room: string, page: Page, { problems }: Seat) {
    this.name = name;
    this.way = way;
    this._room = room;
    this.page = page;
    this.problems = problems;
  }

  /** With a seat that is already taken it is the same person in another tab. */
  static async enter(browser: Browser, way: Way, room: string, name: string, address: string, taken?: Seat) {
    const seat = taken ?? (await seatIn(browser, address));

    await seat.context.addInitScript(called => {
      if (origin !== 'null')
        localStorage.setItem('rejiggie-profile', JSON.stringify({ name: called, color: '#46baff' }));
    }, name);

    const page = await seat.context.newPage();
    const player = new OurPlayer(name, way, room, page, seat);

    player.listen();
    await player.comeBack();

    return player;
  }

  private listen() {
    let connections = 0;

    this.page.on('websocket', socket => {
      if (!new URL(socket.url()).pathname.endsWith('/ws')) return;

      const connection = ++connections;
      const told = new Told();
      let by: 'room' | 'page' = 'room';
      const note = (kind: Heard['kind'], text?: string) =>
        this.heard.push({ at: Date.now(), kind, by, connection, text });

      told.onDoing = told.onMarking = doing => this.heard.push({ ...doing, by, connection });
      note('open');
      socket.on('framereceived', ({ payload }) => {
        const { isReady: wasReady, syncs } = told;

        by = 'room';
        told.read(payload);
        if (told.syncs > syncs) note('room');
        if (told.isReady && !wasReady) note('ready');
        if (typeof payload === 'string' && payload.startsWith('{"type":"position_correction"'))
          note('corrected', payload.slice(0, 1500));
      });
      socket.on('framesent', ({ payload }) => {
        by = 'page';
        if (typeof payload !== 'string') told.read(payload);
      });
      socket.on('close', () => note('closed'));
    });
  }

  async act(dice: Dice): Promise<Act> {
    const kind = dice.weighted({ drag: 12, heap: 1, say: 3 });

    if (kind === 'say') {
      const line = `${this.name} #${++this._lines}`;

      await this.page.evaluate(text => (window as unknown as PageParts).check.say(text), line);

      return { kind, line };
    }

    const chances = Array.from({ length: 18 }, () => dice.next());
    const laid = await this.page.evaluate(
      ([given, isHeap]) => (window as unknown as PageParts).check.drag(given, isHeap),
      [chances, kind === 'heap'] as const,
    );

    return { kind, laid };
  }

  async reload() {
    await this.page.reload();
    await this.arrive();
  }

  async comeBack() {
    await this.page.goto(`${this.way.ours}#/${this._room}`);
    await this.arrive();
  }

  /** Whether the room is open and can be played in: going back or to another room may have loaded the page anew. */
  isInRoom(): Promise<boolean> {
    if (!this.page.url().endsWith(`#/${this._room}`)) return Promise.resolve(false);

    return this.page.evaluate(() => 'check' in window && !!document.querySelector('rejiggie-tabletop'));
  }

  standing(): Promise<Standing> {
    return this.page.evaluate(() => (window as unknown as PageParts).check.standing());
  }

  putBack(): Promise<number> {
    return this.page.evaluate(() => (window as unknown as PageParts).check.putBack());
  }

  async log(): Promise<string> {
    const { told, pieces } = await this.page
      .evaluate(() => (window as unknown as PageParts).check.log())
      .catch((): PageLog => ({ told: [], pieces: [] }));
    const heard = this.heard.map(
      ({ at, kind, by, connection, name = '', piece = '', x, y, rot, text = '' }) => ({
        at,
        text: `${by === 'room' ? '<' : '>'}${connection} ${kind} ${name} ${piece} ${x === undefined ? '' : `${Math.round(x)},${Math.round(y!)} r${rot}`} ${text}`,
      }),
    );
    const lines = [...heard, ...told.map(({ at, text }) => ({ at, text: `  table ${text}` }))];

    return [...lines.sort((a, b) => a.at - b.at).map(({ at, text }) => `${at} ${text}`), ...pieces].join(
      '\n',
    );
  }

  see(): Promise<Seen> {
    return this.page.evaluate(() => (window as unknown as PageParts).check.see());
  }

  async isSettled() {
    const { isConnected, waiting, isBusy } = await this.standing();

    return isConnected && !waiting && !isBusy;
  }

  private async arrive() {
    await this.page.waitForFunction(
      () => {
        const table = document.querySelector('rejiggie-tabletop');
        const parts = window as unknown as PageParts;

        return !!table && !!parts.ng?.getComponent(table)?.tabletop.pieces.length;
      },
      undefined,
      { timeout: 60_000 },
    );
    await this.page.evaluate(install as () => void);
  }
}

export class TheirPlayer implements Player {
  readonly isOurs = false;
  readonly name: string;
  readonly way: Way;
  readonly page: Page;
  readonly problems: string[];
  told = new Told();
  private _lines = 0;
  private _isIn = false;

  private constructor(name: string, way: Way, page: Page, { problems }: Seat) {
    this.name = name;
    this.way = way;
    this.page = page;
    this.problems = problems;
  }

  static async enter(browser: Browser, way: Way, room: string, name: string, address: string) {
    const seat = await seatIn(browser, address);

    await seat.context.addInitScript(() => {
      if (origin !== 'null') localStorage.setItem('help-dismissed', 'yes');
    });

    const page = await seat.context.newPage();
    const player = new TheirPlayer(name, way, page, seat);

    page.on('websocket', socket => {
      if (!new URL(socket.url()).pathname.endsWith('/ws')) return;

      const told = new Told();

      player.told = told;
      player._isIn = false;
      socket.on('framereceived', ({ payload }) => {
        told.read(payload);
        if (told.isReady && player.told === told) player._isIn = true;
      });
      socket.on('framesent', ({ payload }) => typeof payload !== 'string' && told.read(payload));
      socket.on('close', () => {
        if (player.told === told) player._isIn = false;
      });
    });
    await page.goto(`${way.theirs}${room}/`, { waitUntil: 'domcontentloaded' });
    await player.join();

    return player;
  }

  get lumps(): Lump[] {
    return this.told.lumps;
  }

  async act(dice: Dice): Promise<Act> {
    const kind = dice.weighted({ drag: 10, say: 1 });
    const { width, height } = this.page.viewportSize()!;
    const { mouse } = this.page;

    if (kind === 'say') {
      const line = `${this.name} #${++this._lines}`;
      const field = this.page.getByPlaceholder('Enter message here');

      if (!(await field.isVisible())) await this.page.locator('body').press('Enter');

      await field.fill(line, { timeout: 5000 });
      await field.press('Enter');

      return { kind, line };
    }

    await mouse.move(width * (0.3 + 0.6 * dice.next()), height * (0.15 + 0.7 * dice.next()));
    await mouse.down();
    await mouse.move(width * (0.3 + 0.6 * dice.next()), height * (0.15 + 0.7 * dice.next()), {
      steps: dice.int(4, 12),
    });
    await mouse.up();

    return { kind };
  }

  async reload() {
    await this.page.reload({ waitUntil: 'domcontentloaded' });
    await this.join();
  }

  isSettled() {
    return Promise.resolve(this._isIn);
  }

  private async join() {
    await this.page.getByPlaceholder('Enter your name here').fill(this.name);
    await this.page.getByRole('button', { name: 'Join the room' }).click();
    for (let waited = 0; !this._isIn && waited < 40_000; waited += 200) await this.page.waitForTimeout(200);
  }
}
