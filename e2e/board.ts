import { crc32, deflateSync } from 'node:zlib';
import { expect, Page } from '@playwright/test';

export interface TabletopLike {
  pieces: {
    id: string;
    puzzle: number;
    x: number;
    y: number;
    outline: { left: number; top: number; right: number; bottom: number };
  }[];
  selectedCount(): number;
  lockedCount(): number;
  isLocked(pieceId: string): boolean;
  surface: { view: { x: number; y: number; scale: number } };
}

export async function pieceAt(page: Page, id?: string) {
  await page.locator('rejiggie-tabletop canvas.j-tabletop').scrollIntoViewIfNeeded();

  return page.evaluate(wanted => {
    const debug = window as unknown as { ng: { getComponent(el: Element): { tabletop: TabletopLike } } };
    const tabletop = debug.ng.getComponent(document.querySelector('rejiggie-tabletop')!).tabletop;

    const piece = wanted ? tabletop.pieces.find(candidate => candidate.id === wanted)! : tabletop.pieces[0];
    const view = tabletop.surface.view;
    const canvas = document.querySelector('rejiggie-tabletop canvas.j-tabletop') as HTMLCanvasElement;
    const rect = canvas.getBoundingClientRect();

    const boardX = piece.x + (piece.outline.left + piece.outline.right) / 2;
    const boardY = piece.y + (piece.outline.top + piece.outline.bottom) / 2;

    return {
      id: piece.id,
      boardX: piece.x,
      boardY: piece.y,
      x: rect.left + (boardX + view.x) * view.scale,
      y: rect.top + (boardY + view.y) * view.scale,
    };
  }, id);
}

export function drawing(page: Page): Promise<{ drawn: number; idle: boolean; sliding: boolean }> {
  return page.evaluate(() => {
    const debug = window as unknown as {
      ng: {
        getComponent(el: Element): {
          tabletop: { isSliding: boolean; surface: { drawCount: number; isIdle: boolean } };
        };
      };
    };
    const tabletop = debug.ng.getComponent(document.querySelector('rejiggie-tabletop') as Element).tabletop;

    return { drawn: tabletop.surface.drawCount, idle: tabletop.surface.isIdle, sliding: tabletop.isSliding };
  });
}

export async function settled(page: Page): Promise<number> {
  let drawn = -1;

  await expect
    .poll(
      async () => {
        const now = await drawing(page);
        const still = now.idle && now.drawn === drawn;

        drawn = now.drawn;

        return still;
      },
      { intervals: [250], timeout: 15_000 },
    )
    .toBe(true);

  return drawn;
}

export async function counts(page: Page): Promise<{ selected: number; locked: number; pieces: number }> {
  return page.evaluate(() => {
    const debug = window as unknown as { ng: { getComponent(el: Element): { tabletop: TabletopLike } } };
    const tabletop = debug.ng.getComponent(document.querySelector('rejiggie-tabletop')!).tabletop;

    return {
      selected: tabletop.selectedCount(),
      locked: tabletop.lockedCount(),
      pieces: tabletop.pieces.length,
    };
  });
}

export function pngOfRows(width: number, height: number, rowOf: (y: number) => Buffer): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const framed = Buffer.alloc(body.length + 8);

    framed.writeUInt32BE(data.length, 0);
    body.copy(framed, 4);
    framed.writeUInt32BE(crc32(body), body.length + 4);

    return framed;
  };

  const header = Buffer.alloc(13);

  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);

  header.set([8, 2, 0, 0, 0], 8);

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk(
      'IDAT',
      deflateSync(
        Buffer.concat(Array.from({ length: height }, (_, y) => Buffer.concat([Buffer.alloc(1), rowOf(y)]))),
      ),
    ),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

export async function colorsOf(page: Page): Promise<{ puzzle: number; color: number[] }[]> {
  const shot = (await page.screenshot()).toString('base64');

  return page.evaluate(async png => {
    const debug = window as unknown as { ng: { getComponent(el: Element): { tabletop: TabletopLike } } };
    const { pieces, surface } = debug.ng.getComponent(document.querySelector('rejiggie-tabletop')!).tabletop;
    const canvas = document.querySelector('rejiggie-tabletop canvas.j-tabletop')!;
    const { left, top } = canvas.getBoundingClientRect();
    const picture = await createImageBitmap(
      new Blob([Uint8Array.from(atob(png), letter => letter.charCodeAt(0))]),
    );
    const ink = new OffscreenCanvas(picture.width, picture.height).getContext('2d')!;

    ink.drawImage(picture, 0, 0);

    const lightOf = ([red, green, blue]: number[]) => red + green + blue;
    const brightest = ({ data }: ImageData) =>
      Array.from({ length: data.length / 4 }, (_, at) => [...data.slice(at * 4, at * 4 + 3)]).reduce(
        (light, color) => (lightOf(color) > lightOf(light) ? color : light),
      );

    return pieces
      .map(({ puzzle, x, y, outline }) => ({
        puzzle,
        x: left + (x + (outline.left + outline.right) / 2 + surface.view.x) * surface.view.scale,
        y: top + (y + (outline.top + outline.bottom) / 2 + surface.view.y) * surface.view.scale,
      }))
      .filter(({ x, y }) => document.elementFromPoint(x, y) === canvas)
      .map(({ puzzle, x, y }) => ({ puzzle, color: brightest(ink.getImageData(x - 8, y - 8, 17, 17)) }));
  }, shot);
}

export const placeOf = async (page: Page, piece: string) => {
  const { boardX, boardY } = await pieceAt(page, piece);

  return [Math.round(boardX), Math.round(boardY)];
};

export const drag = async (page: Page, piece: string, dx: number, dy: number) => {
  const { x, y } = await pieceAt(page, piece);

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 5 });
  // Let go while the mouse moves, the piece would be thrown.
  await page.waitForTimeout(100);
  await page.mouse.up();
  await settled(page);
};
