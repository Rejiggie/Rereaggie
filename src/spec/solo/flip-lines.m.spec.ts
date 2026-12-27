import { flipLines } from '../../app/solo/flip-lines.m';

const boxAt = (id: number, x: number, y: number, width = 400, pieces = 1, asOne = false) => ({
  id,
  x,
  y,
  width,
  height: 400,
  pieces,
  asOne,
});

describe('the lines that pieces turn over about together', () => {
  // The numbers jiggie.fun's own flip-units.ts gives for these boxes.
  it('are those of jiggie.fun', () => {
    const lines = flipLines(
      [
        boxAt(1, 1000, 1000),
        boxAt(2, 1700, 1100),
        boxAt(3, 4000, 1000, 800, 2),
        boxAt(4, 4000, 3000),
        boxAt(5, 500, 3500, 400, 1, true),
        boxAt(6, 3000, 3400, 400, 1, true),
      ],
      400,
    );

    expect([...lines]).toEqual([
      [1, 1350],
      [2, 1350],
      [3, 4000],
      [4, 4000],
      [5, 1750],
      [6, 1750],
    ]);
  });
});
