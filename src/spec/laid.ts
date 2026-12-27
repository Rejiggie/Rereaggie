import { LaidPuzzle } from '../app/making.m';

export function laid(cols: number, rows: number, { width = 800, height = 450 } = {}): LaidPuzzle {
  const pieces = Array.from({ length: cols * rows }, (_, at) => at);

  return {
    width,
    height,
    cols,
    rows,
    bags: [{ id: 0, name: 'Pieces', color: '#ffffff', pieces, presolved: false }],
    places: pieces.map(at => [(at % cols) * 900, Math.floor(at / cols) * 900]),
  };
}
