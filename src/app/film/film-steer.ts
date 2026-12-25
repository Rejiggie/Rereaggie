import { FilmPace, slowestPlayed, speedNow, stepTo } from './film-time.m';

const lookEvery = 500;
const inStepEvery = 3000;

export function steerFilm(
  video: HTMLVideoElement,
  pace: FilmPace,
  isSolved: () => boolean,
  serverNow: () => number,
): () => void {
  const startedSolved = isSolved();
  const ends = new AbortController();
  let speed = NaN;
  let lookedAt = -Infinity;

  const stepIn = () => {
    if (video.seeking || !(video.duration > 0)) return;

    const place = stepTo(video.currentTime, serverNow(), speed, video.duration);

    if (place !== undefined) video.currentTime = place;
  };

  const look = () => {
    const solved = isSolved();
    const next = speedNow(pace, solved);

    if (next !== speed) {
      speed = next;

      if (speed >= slowestPlayed) {
        video.defaultPlaybackRate = video.playbackRate = speed;
        if (video.paused) void video.play().catch(() => undefined);
      } else video.pause();

      lookedAt = -Infinity;
    }

    const goesOnFromHere = solved && !startedSolved && speedNow(pace, false) !== speed;
    const isDue = speed < slowestPlayed || performance.now() - lookedAt >= inStepEvery;

    if (!speed || goesOnFromHere || !isDue) return;

    lookedAt = performance.now();
    stepIn();
  };

  const begin = () => {
    if (pace.hold !== undefined && !startedSolved) video.currentTime = pace.hold;

    look();
  };

  if (video.readyState) begin();
  else video.addEventListener('loadedmetadata', begin, { once: true, signal: ends.signal });

  video.addEventListener(
    'playing',
    () => {
      if (speed < slowestPlayed) video.pause();
      else if (video.readyState) {
        lookedAt = -Infinity;
        look();
      }
    },
    { signal: ends.signal },
  );

  const timer = setInterval(() => video.readyState && look(), lookEvery);

  return () => {
    clearInterval(timer);
    ends.abort();
  };
}
