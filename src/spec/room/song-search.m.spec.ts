import { songIn, songQuery } from '../../app/room/song-search.m';

describe('what a song is before it is paid for', () => {
  const source = 'https://songs.example';
  const song = {
    title: 'Lake',
    videoId: 'aaaaaaaaaaa',
    lengthSeconds: 200,
    videoThumbnails: [
      { quality: 'high', url: '/high.jpg' },
      { quality: 'default', url: '/small.jpg' },
    ],
  };

  it('asks for the link itself', () => {
    expect(new URL(songQuery(source, 'aaaaaaaaaaa')).searchParams.get('q')).toBe(
      'https://www.youtube.com/watch?v=aaaaaaaaaaa',
    );
  });

  it('takes the song that was asked for, with its small picture', () => {
    expect(songIn([{ ...song, videoId: 'bbbbbbbbbbb', title: 'Hill' }, song], source, song.videoId)).toEqual({
      title: 'Lake',
      seconds: 200,
      picture: 'https://songs.example/small.jpg',
    });
    expect(songIn([], source, song.videoId)).toBeUndefined();
    expect(songIn({ error: 'busy' }, source, song.videoId)).toBeUndefined();
  });

  it('says which songs the room will not take', () => {
    const refusals = [79, 80, 380, 381].map(
      lengthSeconds => songIn([{ ...song, lengthSeconds }], source, song.videoId)?.refusal,
    );

    expect(refusals).toEqual(['short', undefined, undefined, 'tooLong']);
  });

  it('shows no picture from another address than that of the source', () => {
    for (const url of ['javascript:alert(1)', 'https://elsewhere.example/small.jpg']) {
      const videoThumbnails = [{ quality: 'default', url }];

      expect(songIn([{ ...song, videoThumbnails }], source, song.videoId)).not.toHaveProperty('picture');
    }
  });
});
