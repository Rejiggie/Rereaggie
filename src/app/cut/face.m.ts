import { FilmPace, isFilmName, paceOf } from '../film/film-time.m';
import { ReaggieSet } from '../transport/frames.s';

/** Where a point of a puzzle lies on its picture, both from 0 to 1: x is `[0] u + [1] v + [2]`, y is `[3] u + [4] v + [5]`. */
export type FaceTransform = readonly [number, number, number, number, number, number];

export interface ReaggieFace {
  url: string;
  at: FaceTransform;

  width: number;
  height: number;

  film?: FilmPace & { set: number };
}

const whole: FaceTransform = [1, 0, 0, 0, 1, 0];

export function facesOf(
  set: ReaggieSet,
  picture: string | undefined,
  back: string | undefined,
  at = 0,
): { front?: ReaggieFace; back?: ReaggieFace } {
  const size = { width: set.imageWidth, height: set.imageHeight };
  const front = transformOf(set.xf);
  const film = isFilmName(set.image)
    ? { film: { set: at, ...paceOf(set.speed, set.speedReset, set.hold) } }
    : undefined;
  const behind = isFilmName(set.image2)
    ? { film: { set: at, ...paceOf(set.speed2, set.speedReset2, set.hold2) } }
    : undefined;

  return {
    ...(picture && (film || !isWhole(front)) ? { front: { url: picture, at: front, ...size, ...film } } : {}),
    ...(back ? { back: { url: back, at: transformOf(set.xf2), ...size, ...behind } } : {}),
  };
}

export function nameOf({ url, at, width, height, film }: ReaggieFace): string {
  const played = film ? [film.set, film.speed, film.resets, film.hold ?? ''] : [];

  return `${url}#${[width, height, ...at, ...played].join(',')}`;
}

export function isWhole(at: FaceTransform): boolean {
  return at.every((value, index) => Math.abs(value - whole[index]) < 1e-6);
}

function transformOf(raw: unknown): FaceTransform {
  return Array.isArray(raw) && raw.length === 6 && raw.every(value => Number.isFinite(value))
    ? (raw as unknown as FaceTransform)
    : whole;
}
