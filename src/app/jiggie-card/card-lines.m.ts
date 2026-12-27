import { linesOf } from 'rejiggie-client/bingo/bingo.m';

const cardSide = 5;

export interface CardLine {
  kind: 'row' | 'column' | 'falling' | 'rising';
  at: number;
}

const diagonals: Record<number, 'falling' | 'rising'> = {
  [cardSide + 1]: 'falling',
  [cardSide - 1]: 'rising',
};

export function placeOf([first, second]: readonly number[]): CardLine {
  const step = second - first;

  if (step === 1) return { kind: 'row', at: first / cardSide + 1 };

  return step === cardSide ? { kind: 'column', at: first + 1 } : { kind: diagonals[step], at: 1 };
}

export const keyOf = ({ kind, at }: CardLine) => `${kind}${at}`;

export function fullLines(grid: readonly { checked: boolean }[]): number[][] {
  return linesOf(cardSide).filter(line => line.every(at => grid[at]?.checked));
}
