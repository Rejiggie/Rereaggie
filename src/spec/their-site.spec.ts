import { isJiggieFun } from '../app/their-site';

describe('the rooms are those of jiggie.fun itself', () => {
  it('on their own site, and in the program when it says so', () => {
    expect(isJiggieFun('https://jiggie.fun')).toBe(true);
    expect(isJiggieFun('http://localhost:23544', 'https://jiggie.fun')).toBe(true);
  });

  it('never beside another server, or when nothing says which it is', () => {
    expect(isJiggieFun('http://localhost:23545')).toBe(false);
    expect(isJiggieFun('http://localhost:23544', 'http://localhost:5080')).toBe(false);
    expect(isJiggieFun('http://localhost:23544', '')).toBe(false);
    expect(isJiggieFun('https://jiggie.fun.example')).toBe(false);
  });
});
