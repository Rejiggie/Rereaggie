import { SongDetails } from 'rejiggie-client/jukebox/jukebox.m';
import { songIn, songQuery, songSources } from './song-search.m';

const patience = 5000;

let answeredBefore: string | undefined;

export async function findSong(videoId: string): Promise<SongDetails | undefined> {
  if (answeredBefore) {
    const song = await askedOf(answeredBefore, videoId).catch(() => undefined);

    if (song) return song;
  }

  const stop = new AbortController();

  try {
    return await Promise.any(
      songSources
        .filter(source => source !== answeredBefore)
        .map(async source => {
          const song = await askedOf(source, videoId, stop.signal);

          answeredBefore = source;

          return song;
        }),
    );
  } catch {
    return undefined;
  } finally {
    stop.abort();
  }
}

async function askedOf(source: string, videoId: string, stop?: AbortSignal): Promise<SongDetails> {
  const signal = AbortSignal.any([AbortSignal.timeout(patience), ...(stop ? [stop] : [])]);
  const answer = await fetch(songQuery(source, videoId), {
    signal,
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  });
  const song = answer.ok ? songIn(await answer.json(), source, videoId) : undefined;

  if (!song) throw new Error('Not found there.');

  return song;
}
