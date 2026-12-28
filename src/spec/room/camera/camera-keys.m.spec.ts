import { screenToBoard } from 'rejiggie-client/tabletop/surface/view.m';
import { cameraMoveOf, viewOfPart, viewOfPieces } from '../../../app/room/camera/camera-keys.m';

const pressed = (key: string, held: Partial<Parameters<typeof cameraMoveOf>[0]> = {}) =>
  cameraMoveOf({ key, shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, ...held });

describe('the keys of the camera', () => {
  it('know the whole table, all pieces, closer and farther', () => {
    expect(pressed('Home')).toBe('table');
    expect(pressed('End')).toBe('pieces');
    expect(pressed('+', { shiftKey: true })).toEqual({ zoom: 1.2 });
    expect(pressed('=')).toEqual({ zoom: 1.2 });
    expect(pressed('-')).toEqual({ zoom: 0.8 });
  });

  it('lay the nine letters over the table as they lie on the keyboard', () => {
    const at = (letter: string) => pressed(letter, { shiftKey: true });

    expect(at('Q')).toEqual({ part: { x: -1, y: -1 } });
    expect(at('W')).toEqual({ part: { x: 0, y: -1 } });
    expect(at('E')).toEqual({ part: { x: 1, y: -1 } });
    expect(at('A')).toEqual({ part: { x: -1, y: 0 } });
    expect(at('S')).toEqual({ part: { x: 0, y: 0 } });
    expect(at('D')).toEqual({ part: { x: 1, y: 0 } });
    expect(at('Z')).toEqual({ part: { x: -1, y: 1 } });
    expect(at('X')).toEqual({ part: { x: 0, y: 1 } });
    expect(at('C')).toEqual({ part: { x: 1, y: 1 } });
  });

  it('leave the letters without Shift, the other letters and what the browser uses', () => {
    expect(pressed('q')).toBeUndefined();
    expect(pressed('F', { shiftKey: true })).toBeUndefined();
    expect(pressed('Shift', { shiftKey: true })).toBeUndefined();
    expect(pressed('+', { ctrlKey: true })).toBeUndefined();
    expect(pressed('-', { metaKey: true })).toBeUndefined();
    expect(pressed('Z', { shiftKey: true, ctrlKey: true })).toBeUndefined();
  });
});

describe('where a part of the table comes', () => {
  const board = { left: -100, top: -50, width: 4000, height: 3000 };
  const window = { width: 1000, height: 600, covered: { left: 100, right: 300 } };

  it('puts a corner of the table a piece from the corner of the free window', () => {
    const start = viewOfPart({ x: -1, y: -1 }, board, window, 0.5, 40);
    const end = viewOfPart({ x: 1, y: 1 }, board, window, 0.5, 40);

    expect(screenToBoard(start, 100, 0)).toEqual({ x: -140, y: -90 });
    expect(screenToBoard(end, 700, 600)).toEqual({ x: 3940, y: 2990 });
  });

  it('puts the middle of the table in the middle of the free window', () => {
    const middle = viewOfPart({ x: 0, y: 0 }, board, window, 0.5, 40);

    expect(screenToBoard(middle, 400, 300)).toEqual({ x: 1900, y: 1450 });
  });

  it('shows all pieces with a tenth of the window to spare', () => {
    const pieces = { left: 500, top: 700, width: 900, height: 300 };
    const view = viewOfPieces(pieces, window);

    expect(view.scale).toBeCloseTo((0.9 * 600) / 900);
    expect(screenToBoard(view, 400, 300).x).toBeCloseTo(950);
    expect(screenToBoard(view, 400, 300).y).toBeCloseTo(850);
  });
});
