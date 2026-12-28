import { SongDetails } from 'rejiggie-client/jukebox/jukebox.m';

export const songSources = ['https://invidious.nerdvpn.de', 'https://yewtu.be', 'https://inv.nadeko.net'];

const shortestSong = 80;
const longestSong = 380;

interface FoundSong {
  title?: unknown;
  videoId?: unknown;
  lengthSeconds?: unknown;
  videoThumbnails?: readonly { quality?: unknown; url?: unknown }[];
}

export function songQuery(source: string, videoId: string): string {
  const address = encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`);

  return `${source}/api/v1/search?q=${address}&type=video`;
}

export function songIn(answer: unknown, source: string, videoId: string): SongDetails | undefined {
  const found = Array.isArray(answer)
    ? (answer as FoundSong[]).find(song => song?.videoId === videoId)
    : undefined;
  const seconds = found?.lengthSeconds;

  if (!found || typeof found.title !== 'string' || typeof seconds !== 'number' || !(seconds > 0))
    return undefined;

  const small = found.videoThumbnails?.find(({ quality }) => quality === 'default');
  const picture = pictureAt(small?.url ?? found.videoThumbnails?.[0]?.url, source);

  return {
    title: found.title,
    seconds,
    ...(picture ? { picture } : {}),
    ...(seconds < shortestSong ? { refusal: 'short' } : seconds > longestSong ? { refusal: 'tooLong' } : {}),
  };
}

function pictureAt(address: unknown, source: string): string | undefined {
  if (typeof address !== 'string' || !URL.canParse(address, source)) return undefined;

  const { origin, href } = new URL(address, source);

  return origin === source ? href : undefined;
}
