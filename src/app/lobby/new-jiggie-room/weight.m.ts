export interface Weighed {
  picture?: string;
  width: number;
  height: number;
}

const bytesPerPixel = 8;

export const heavy = 512 * 1024 * 1024;
export const tooHeavy = 2 * heavy;

export function weightOf(puzzles: readonly Weighed[]): number {
  const sizes = new Map(
    puzzles.flatMap(({ picture, width, height }) => (picture ? [[picture, width * height] as const] : [])),
  );

  return [...sizes.values()].reduce((sum, pixels) => sum + pixels * bytesPerPixel, 0);
}
