import { pageAt } from '../app/routes';

describe('the page fetched first where Re:reaggie stands alone', () => {
  const before = globalThis.location;
  const at = (hash: string) => {
    Object.defineProperty(globalThis, 'location', { value: { hash }, configurable: true });

    return pageAt('');
  };

  afterAll(() => Object.defineProperty(globalThis, 'location', { value: before, configurable: true }));

  it('is the lobby, a room or one of the framed pages', () => {
    expect(at('')?.path).toBe('');
    expect(at('#/?key=boats')).toBe(at(''));
    expect(at('#/AbCdEf')?.path).toBe(':room');
    expect(at('#/rules')?.children?.map(({ path }) => path)).toContain('rules');

    for (const page of ['account', 'puzzles', 'bingo', 'lorecomics'])
      expect(at(`#/${page}`)).toBe(at('#/rules'));

    expect(at('#/bingo?token=theirs')).toBe(at('#/rules'));
  });
});
