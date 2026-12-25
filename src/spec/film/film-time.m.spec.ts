import {
  isFilmName,
  paceOf,
  placeAt,
  slowestSpeed,
  speedAt,
  speedNow,
  speedPlace,
  stepTo,
} from '../../app/film/film-time.m';

describe('the time of a video in a room', () => {
  it('is a video by its name', () => {
    expect(['ab/cd/x.webm', 'x.mp4', 'x.png', undefined].map(isFilmName)).toEqual([true, true, false, false]);
  });

  it('takes nothing strange for a pace', () => {
    expect(paceOf(undefined, undefined, undefined)).toEqual({ speed: 1, resets: false });
    expect(paceOf(0, 'yes', -1)).toEqual({ speed: 1, resets: false });
    expect(paceOf(0.5, true, 2)).toEqual({ speed: 0.5, resets: true, hold: 2 });
  });

  it('gets its own speed once solved where the room says so', () => {
    expect(speedNow({ speed: 0.5, resets: true }, false)).toBe(0.5);
    expect(speedNow({ speed: 0.5, resets: true }, true)).toBe(1);
    expect(speedNow({ speed: 0.5, resets: false }, true)).toBe(0.5);
    expect([false, true].map(solved => speedNow({ speed: 0.5, resets: false, hold: 3 }, solved))).toEqual([
      0, 1,
    ]);
  });

  it('is at the same place for everyone', () => {
    expect(placeAt(25_000, 1, 10)).toBe(5);
    expect(placeAt(25_000, 0.5, 10)).toBe(2.5);
  });

  it('steps only when it is too far off', () => {
    expect(stepTo(5.2, 25_000, 1, 10)).toBeUndefined();
    expect(stepTo(7, 25_000, 1, 10)).toBe(5);
    expect(stepTo(9.9, 20_000, 1, 10)).toBeUndefined();
    expect(stepTo(0, 1000, 1, 0.3)).toBeUndefined();
    expect(stepTo(0, 1000, 0, 10)).toBeUndefined();
    expect(stepTo(0, 10_000, 1 / 64, 10)).toBeCloseTo(10 / 64);
  });

  it('halves its speed for each step down the slider', () => {
    expect(speedAt(-1)).toBe(0.5);
    expect(speedAt(-99)).toBe(slowestSpeed);
    expect(speedAt(speedPlace(0.25))).toBe(0.25);
  });
});
