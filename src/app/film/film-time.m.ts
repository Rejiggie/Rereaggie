/** Browsers play no slower; a slower film is moved along instead. */
export const slowestPlayed = 1 / 16;

const farOff = 0.5;
const shortestKept = 0.5;

export interface FilmPace {
  speed: number;

  resets: boolean;

  hold?: number;
}

export const ownPace: FilmPace = { speed: 1, resets: false };

export const slowestSpeed = 1 / 512;

export function speedPlace(speed: number): number {
  return Math.log2(speed);
}

export function speedAt(place: number): number {
  return Math.min(1, Math.max(slowestSpeed, 2 ** place));
}

export function isFilmName(image: string | undefined): boolean {
  return !!image && /webm|mp4/.test(image);
}

export function paceOf(speed: unknown, resets: unknown, hold: unknown): FilmPace {
  return {
    speed: typeof speed === 'number' && speed > 0 && speed <= 1 ? speed : 1,
    resets: resets === true,
    ...(typeof hold === 'number' && hold >= 0 ? { hold } : {}),
  };
}

export function speedNow({ speed, resets, hold }: FilmPace, solved: boolean): number {
  if (hold !== undefined) return solved ? 1 : 0;

  return solved && resets ? 1 : speed;
}

export function placeAt(ms: number, speed: number, seconds: number): number {
  return ((((ms / 1000) * speed) % seconds) + seconds) % seconds;
}

export function stepTo(at: number, ms: number, speed: number, seconds: number): number | undefined {
  if (!speed || !(seconds / speed >= shortestKept) || !Number.isFinite(seconds)) return undefined;

  const wanted = placeAt(ms, speed, seconds);
  const apart = Math.abs(wanted - at);
  const near = speed < slowestPlayed ? 1 / 60 : Math.min(farOff * speed, seconds / 4);

  return Math.min(apart, seconds - apart) > near ? wanted : undefined;
}
