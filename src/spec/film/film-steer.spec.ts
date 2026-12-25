import { steerFilm } from '../../app/film/film-steer';

class FakeVideo extends EventTarget {
  readyState = 0;
  seeking = false;
  duration = 10;
  currentTime = 0;
  playbackRate = 1;
  defaultPlaybackRate = 1;
  paused = true;

  play() {
    this.paused = false;

    return Promise.resolve();
  }

  pause() {
    this.paused = true;
  }

  load() {
    this.readyState = 4;
    this.dispatchEvent(new Event('loadedmetadata'));
  }
}

describe('steering a video', () => {
  let now: number;
  let solved: boolean;
  let end: (() => void) | undefined;

  const steer = (pace: Parameters<typeof steerFilm>[1]) => {
    const video = new FakeVideo();

    end = steerFilm(
      video as unknown as HTMLVideoElement,
      pace,
      () => solved,
      () => now,
    );
    video.load();

    return video;
  };

  beforeEach(() => {
    jest.useFakeTimers();
    now = 25_000;
    solved = false;
  });

  afterEach(() => {
    end?.();
    jest.useRealTimers();
  });

  it('joins the others where they are', () => {
    const video = steer({ speed: 0.5, resets: false });

    expect(video.currentTime).toBe(2.5);
    expect(video.playbackRate).toBe(0.5);
    expect(video.paused).toBe(false);
  });

  it('stands still until the puzzle is solved, and plays on from there', () => {
    const video = steer({ speed: 1, resets: false, hold: 3 });

    expect(video.currentTime).toBe(3);
    expect(video.paused).toBe(true);

    solved = true;
    jest.advanceTimersByTime(600);

    expect(video.paused).toBe(false);
    expect(video.currentTime).toBe(3);
  });

  it('moves a very slow one along itself', () => {
    const video = steer({ speed: 1 / 100, resets: false });

    expect(video.paused).toBe(true);
    expect(video.currentTime).toBeCloseTo(0.25);

    now += 5000;
    jest.advanceTimersByTime(600);

    expect(video.currentTime).toBeCloseTo(0.3);
  });

  it('stops when the player of it ends', () => {
    const video = steer({ speed: 1, resets: false, hold: 3 });

    end?.();
    solved = true;
    jest.advanceTimersByTime(5000);

    expect(video.paused).toBe(true);
  });
});
