import { CardLine } from './card-lines.m';

const names: Record<CardLine['kind'], (at: number) => string> = {
  row: at => $localize`:@@jiggieBingo.row:row ${at}:number:`,
  column: at => $localize`:@@jiggieBingo.column:column ${at}:number:`,
  falling: () => $localize`:@@jiggieBingo.falling:the diagonal from the top left`,
  rising: () => $localize`:@@jiggieBingo.rising:the diagonal from the top right`,
};

export const namesOf = (lines: readonly CardLine[]) =>
  lines.map(({ kind, at }) => names[kind](at)).join(', ');
