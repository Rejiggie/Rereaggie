import { JukeboxState, Track } from 'rejiggie-client/shapes/hub.s';

export interface ReaggieSong {
  id: string;
  title: string;
  channel: string;
  skip: boolean;
  playcount: number;
  ext?: string;
}

export interface ReaggiePlaylist {
  playlist?: ReaggieSong[];
  currentlyPlaying?: string;
  ext?: string;
  timeStarted?: number;

  minPrice?: number;
  stop?: boolean;
}

const answers: [begin: string, meaning: string][] = [
  ['Enqueued', 'paid'],
  ['The puzzle is finished', 'finished'],
  ['You already have an order', 'busy'],
  ['Minimum offer', 'price'],
  ['Connect more pieces', 'points'],
  ['Needs to be a youtube', 'link'],
  ['Bad URL', 'link'],
  ["Couldn't parse the video", 'link'],
  ['Not categorized as music', 'notMusic'],
  ['Video too long', 'tooLong'],
  ['Video too short', 'short'],
  ["Couldn't find compatible", 'video'],
  ['Failed to download', 'failed'],
  ['Something wrong happened', 'failed'],
  ['No such jukebox', 'refused'],
];

export function answerIn(line: string): string | undefined {
  return answers.find(([begin]) => line.startsWith(begin))?.[1];
}

export function fetchedIn(code: string): number {
  return Math.min(100, Number(/<progress[^>]*\bvalue="(\d+)/.exec(code)?.[1] ?? 0));
}

export function withNews(held: ReaggiePlaylist, news: ReaggiePlaylist): ReaggiePlaylist {
  const { playlist, currentlyPlaying, ext, timeStarted, minPrice, stop } = news;

  return {
    playlist: playlist ?? held.playlist,
    minPrice: minPrice ?? held.minPrice,
    ...(stop
      ? {}
      : {
          currentlyPlaying: currentlyPlaying ?? held.currentlyPlaying,
          timeStarted: timeStarted ?? held.timeStarted,
          ext: currentlyPlaying && currentlyPlaying !== held.currentlyPlaying ? ext : (ext ?? held.ext),
        }),
  };
}

export function jukeboxOf(held: ReaggiePlaylist, fetched?: number): JukeboxState {
  const songs = (held.playlist ?? []).map((song, id) => ({ song, track: trackOf(song, id) }));
  const at = songs.findIndex(({ song }) => song.id === held.currentlyPlaying);
  const playing = at >= 0 ? songs[at].track : null;
  const waiting = songs.filter(({ song }, id) => id !== at && !song.skip);

  return {
    playing,
    startedAtUtc: playing && held.timeStarted ? new Date(held.timeStarted).toISOString() : null,
    queue: waiting.filter(({ song }) => !song.playcount).map(({ track }) => track),
    again: waiting.filter(({ song }) => song.playcount > 0).map(({ track }) => track),
    fetched,
    removed: songs.filter(({ song }, id) => id !== at && song.skip).map(({ track }) => track),
    price: (held.minPrice ?? 0) + 1,
  };
}

export function songFileOf(held: ReaggiePlaylist, videoId: string): string | undefined {
  const song = held.playlist?.find(({ id }) => id === videoId);

  if (!/^[\w-]+$/.test(videoId) || (!song && held.currentlyPlaying !== videoId)) return undefined;

  const ext = song?.ext ?? (held.currentlyPlaying === videoId ? held.ext : undefined) ?? 'webm';

  return /^\w+$/.test(ext) ? `${videoId}.${ext}` : undefined;
}

function trackOf(song: ReaggieSong, id: number): Track {
  return {
    id,
    videoId: song.id,
    title: song.title,
    seconds: 0,
    addedBy: '',
    addedByName: '',
    place: id + 1,
  };
}
