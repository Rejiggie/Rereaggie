import { Dice } from './dice.ts';
import { picture } from './picture.ts';

/** A server on the same computer sees no provider behind an address, and makes no room without one. */
const headers = { 'x-asnum': '64512' };
const [width, height] = [1920, 1080];

const perPicture = 1024;

export interface RoomWish {
  pieces: number;
  name?: string;
  seed?: number;
  fields?: Record<string, string>;
}

export interface OwnRoom {
  id: string;
  secret: string;
}

export async function makeRoom(server: URL, wish: RoomWish): Promise<string> {
  return (await makeOwnRoom(server, wish)).id;
}

export async function makeOwnRoom(server: URL, wish: RoomWish): Promise<OwnRoom> {
  const { pieces, name = 'check', seed = 1, fields = {} } = wish;
  const pictures = Math.ceil(pieces / perPicture);
  const rows = Math.max(2, Math.round(Math.sqrt((pieces / pictures) * (height / width))));
  const cols = Math.max(2, Math.floor(pieces / pictures / rows));
  const each = cols * rows;
  const count = each * pictures;
  const cell = { x: (width / cols) * 1.35, y: (height / rows) * 1.35 };
  const across = Math.ceil(Math.sqrt(((count * cell.y) / cell.x) * 1.8));
  const spots = shuffled(count, new Dice(seed));
  const layouts = Array.from({ length: pictures }, (_, set) => ({
    bags: [
      {
        id: 0,
        name: 'Loose',
        color: '#ffffff',
        pieces: Array.from({ length: each }, (_, piece) => piece),
        presolved: false,
      },
    ],
    setConfig: { cols, rows },
    positions: spots
      .slice(set * each, (set + 1) * each)
      .map(spot => [Math.round((spot % across) * cell.x), Math.round(Math.floor(spot / across) * cell.y)]),
  }));
  const { id: intent } = await answerOf<{ id: string }>(fetch(new URL('/api/intent', server), { headers }));

  for (let number = 0; number < pictures; number++) {
    const form = new FormData();

    form.append('id', intent);
    form.append('sizes', `${width},${height}`);
    form.append(
      'files',
      new Blob([new Uint8Array(picture(width, height, number))], { type: 'image/png' }),
      `${number}.png`,
    );
    await answerOf(fetch(new URL('/api/intent', server), { method: 'POST', body: form, headers }));
  }

  const form = new FormData();
  const all: Record<string, string> = {
    intent,
    size: Array<string>(pictures).fill(`${width},${height}`).join(';'),
    layouts: JSON.stringify(layouts),
    pieces: `${count}`,
    name,
    autism: '2',
    tabSize: '0.1',
    jitter: '0.04',
    cornerJitter: '0.008',
    tags: '[]',
    ...fields,
  };

  for (const [key, value] of Object.entries(all)) form.append(key, value);

  const made = await answerOf<Partial<OwnRoom>>(
    fetch(new URL('/api/create-room', server), { method: 'POST', body: form, headers }),
  );

  if (!made.id) throw new Error(`the server made no room: ${JSON.stringify(made).slice(0, 200)}`);

  return { id: made.id, secret: made.secret ?? '' };
}

async function answerOf<T>(asked: Promise<Response>): Promise<T> {
  const answer = await asked;
  const text = await answer.text();

  if (!answer.ok) throw new Error(`${answer.url} answered ${answer.status}: ${text.slice(0, 200)}`);

  return (text.startsWith('{') ? JSON.parse(text) : {}) as T;
}

function shuffled(count: number, dice: Dice): number[] {
  const all = Array.from({ length: count }, (_, at) => at);

  for (let at = count - 1; at > 0; at--) {
    const other = dice.int(0, at);

    [all[at], all[other]] = [all[other], all[at]];
  }

  return all;
}
