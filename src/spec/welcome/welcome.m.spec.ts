import { takeFirstVisit, welcomeAgain, welcomedKey } from '../../app/welcome/welcome.m';

const kept = new Map<string, string>();
let refuses = false;

beforeEach(() => {
  kept.clear();
  refuses = false;
  globalThis.localStorage = {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (refuses) throw new Error('refused');

      kept.set(key, value);
    },
    removeItem: (key: string) => kept.delete(key),
  } as unknown as Storage;
});

describe('the welcome at a first visit', () => {
  it('is for the first visit of a browser only', () => {
    expect([takeFirstVisit(), takeFirstVisit()]).toEqual([true, false]);
    expect(kept.has(welcomedKey)).toBe(true);
  });

  it('comes once more after its language was changed', () => {
    takeFirstVisit();
    welcomeAgain();

    expect([takeFirstVisit(), takeFirstVisit()]).toEqual([true, false]);
  });

  it('stays away where nothing is kept, or it would come at every visit', () => {
    refuses = true;

    expect(takeFirstVisit()).toBe(false);
  });
});
