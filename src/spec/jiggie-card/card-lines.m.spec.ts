import { fullLines, keyOf, placeOf } from '../../app/jiggie-card/card-lines.m';

const gridOf = (...checked: number[]) =>
  Array.from({ length: 25 }, (_, at) => ({ checked: checked.includes(at) }));

describe('the full lines of a Reaggie bingo card', () => {
  it('finds a row, a column and both diagonals', () => {
    expect(fullLines(gridOf(5, 6, 7, 8, 9))).toEqual([[5, 6, 7, 8, 9]]);
    expect(fullLines(gridOf(2, 7, 12, 17, 22))).toEqual([[2, 7, 12, 17, 22]]);
    expect(fullLines(gridOf(0, 6, 12, 18, 24))).toEqual([[0, 6, 12, 18, 24]]);
    expect(fullLines(gridOf(4, 8, 12, 16, 20))).toEqual([[4, 8, 12, 16, 20]]);
  });

  it('finds none in four of a line, five elsewhere or no card at all', () => {
    expect(fullLines(gridOf(0, 1, 2, 3))).toEqual([]);
    expect(fullLines(gridOf(3, 4, 5, 6, 7))).toEqual([]);
    expect(fullLines([])).toEqual([]);
  });

  it('says which line it is', () => {
    const keysOf = (...checked: number[]) => fullLines(gridOf(...checked)).map(line => keyOf(placeOf(line)));

    expect(keysOf(5, 6, 7, 8, 9)).toEqual(['row2']);
    expect(keysOf(2, 7, 12, 17, 22)).toEqual(['column3']);
    expect(keysOf(0, 6, 12, 18, 24)).toEqual(['falling1']);
    expect(keysOf(4, 8, 12, 16, 20)).toEqual(['rising1']);
  });

  it('counts every line of a whole card', () => {
    expect(fullLines(gridOf(...Array.from({ length: 25 }, (_, at) => at)))).toHaveLength(12);
  });
});
