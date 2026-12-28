import { heavy, tooHeavy, weightOf } from '../../app/lobby/new-jiggie-room/weight.m';

const lake = { picture: 'lake', width: 8192, height: 8192 };

describe('the memory of a room', () => {
  it('is eight bytes for each pixel', () => {
    expect(weightOf([{ picture: 'lake', width: 100, height: 50 }])).toBe(40_000);
  });

  it('counts a picture that is there twice once', () => {
    expect(weightOf([lake, lake])).toBe(heavy);
    expect(weightOf([lake, { ...lake, picture: 'hill' }])).toBe(tooHeavy);
  });

  it('is nothing without a picture', () => {
    expect(weightOf([{ width: 9000, height: 9000 }])).toBe(0);
  });
});
