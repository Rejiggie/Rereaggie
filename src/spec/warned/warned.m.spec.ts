import { timeLeftOf } from '../../app/warned/warned.m';

describe('how long a ban lasts', () => {
  it('is said in the largest unit it fills', () => {
    expect(['90061 seconds', '3601 seconds', '59 seconds', '0 seconds'].map(timeLeftOf)).toEqual([
      { unit: 'day', count: 2 },
      { unit: 'hour', count: 2 },
      { unit: 'minute', count: 1 },
      { unit: 'minute', count: 1 },
    ]);
    expect(timeLeftOf('never')).toBeUndefined();
    expect(timeLeftOf(undefined)).toBeUndefined();
  });
});
