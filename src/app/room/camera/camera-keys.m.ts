import { Point } from 'rejiggie-client/shapes/plane.s';
import { Bounds } from 'rejiggie-client/tabletop/piece/piece.m';
import { BoardView, Covered, fitView, ViewportSize } from 'rejiggie-client/tabletop/surface/view.m';

export type CameraMove = 'table' | 'pieces' | { zoom: number } | { part: Point };

const parts = ['qwe', 'asd', 'zxc'];

type Pressed = Pick<KeyboardEvent, 'key' | 'shiftKey' | 'ctrlKey' | 'altKey' | 'metaKey'>;

export function cameraMoveOf({ key, shiftKey, ctrlKey, altKey, metaKey }: Pressed): CameraMove | undefined {
  if (ctrlKey || altKey || metaKey) return undefined;
  if (key === 'Home') return 'table';
  if (key === 'End') return 'pieces';
  if (key === '+' || key === '=') return { zoom: 1.2 };
  if (key === '-' || key === '_') return { zoom: 0.8 };
  if (!shiftKey || key.length !== 1) return undefined;

  const y = parts.findIndex(row => row.includes(key.toLowerCase()));

  return y < 0 ? undefined : { part: { x: parts[y].indexOf(key.toLowerCase()) - 1, y: y - 1 } };
}

export interface OpenWindow extends ViewportSize {
  covered: Covered;
}

export function viewOfPart(
  part: Point,
  board: Bounds,
  { width, height, covered }: OpenWindow,
  scale: number,
  margin: number,
): BoardView {
  const along = (side: number, start: number, size: number, from: number, to: number) =>
    side < 0
      ? from / scale - start + margin
      : side > 0
        ? to / scale - start - size - margin
        : (from + to) / 2 / scale - start - size / 2;

  return {
    x: along(part.x, board.left ?? 0, board.width, covered.left, width - covered.right),
    y: along(part.y, board.top ?? 0, board.height, 0, height),
    scale,
  };
}

export function viewOfPieces(pieces: Bounds, window: OpenWindow): BoardView {
  const width = pieces.width / 0.9;
  const height = pieces.height / 0.9;

  return fitView(
    {
      width,
      height,
      left: (pieces.left ?? 0) - (width - pieces.width) / 2,
      top: (pieces.top ?? 0) - (height - pieces.height) / 2,
    },
    window,
    window.covered,
  );
}
