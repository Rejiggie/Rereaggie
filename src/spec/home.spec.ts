import { roomPath } from '../app/home';

describe('the address of a jiggie.fun room here', () => {
  it('is under Re:reaggie beside Re:jiggie, and at the top where Re:reaggie stands alone', () => {
    expect(roomPath('/reaggie', 'AbCdEf')).toBe('/reaggie/AbCdEf');
    expect(roomPath('/', 'AbCdEf')).toBe('/AbCdEf');
  });
});
