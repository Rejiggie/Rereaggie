import { freeSpaceOf } from '../app/free-space.m';

describe('the free space of their server', () => {
  it.each([
    ['123G', '123 GB'],
    ['1.2T', '1.2 TB'],
    ['1,2T', '1,2 TB'],
    ['640M', '640 MB'],
  ])('%s is %s', (printed, said) => expect(freeSpaceOf(printed)).toBe(said));

  it.each([['123'], [''], [undefined], ['Avail']])('is left out for %j', printed =>
    expect(freeSpaceOf(printed)).toBeUndefined(),
  );
});
