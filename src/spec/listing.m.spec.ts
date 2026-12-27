import { busiestFirst, summaryOf } from '../app/listing.m';

describe('a listed Reaggie room', () => {
  it('becomes a card that leads to its page here', () => {
    expect(
      summaryOf(
        {
          id: 'AbCdEf',
          name: 'Lake',
          pieces: 24,
          sets: 1,
          players: 2,
          completion: 0.25,
          startTime: 1_766_448_000_000,
          hidePreview: true,
          hostName: 'Juno',
        },
        'reaggie/AbCdEf',
      ),
    ).toMatchObject({
      url: 'reaggie/AbCdEf',
      playerCount: 2,
      pieceCount: 24,
      progress: 0.25,
      isLive: true,
      startedUtc: '2025-12-23T00:00:00.000Z',
      settings: { pre: true, jigchan: false },
      creator: { name: 'Juno' },
    });
  });

  it('says so when there is a video in it', () => {
    const room = { id: 'AbCdEf', name: 'Lake' };

    expect(summaryOf({ ...room, hasVideo: true }, 'AbCdEf').playTags).toEqual(['video']);
    expect(summaryOf(room, 'AbCdEf').playTags).toEqual([]);
  });

  it('comes after those with more players, and then after those that are less done', () => {
    const rooms = [
      { id: 'empty', name: '' },
      { id: 'done', name: '', players: 2, completion: 0.9 },
      { id: 'busy', name: '', players: 5, completion: 1 },
      { id: 'begun', name: '', players: 2, completion: 0.1 },
    ];

    expect(busiestFirst(rooms).map(({ id }) => id)).toEqual(['busy', 'begun', 'done', 'empty']);
  });

  it('has no start or maker where the server names none', () => {
    expect(summaryOf({ id: 'AbCdEf', name: '', startTime: null }, 'AbCdEf')).toMatchObject({
      name: 'AbCdEf',
      startedUtc: null,
      creator: null,
      isLive: false,
    });
  });
});
