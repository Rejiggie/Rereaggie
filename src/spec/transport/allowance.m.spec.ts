import { Allowance } from '../../app/transport/allowance.m';

describe('Allowance', () => {
  beforeEach(() => jest.useFakeTimers({ now: 1_000_000 }));
  afterEach(() => jest.useRealTimers());

  it('gives all at once, then so many a second, and never saves up more', () => {
    const allowance = new Allowance(1, 3);
    const takes = (count: number, cost?: number) =>
      Array.from({ length: count }, () => allowance.take(cost)).filter(taken => taken).length;

    expect(takes(5)).toBe(3);

    jest.advanceTimersByTime(1000);

    expect(takes(5)).toBe(1);

    jest.advanceTimersByTime(60_000);

    expect(takes(5, 1.4)).toBe(2);
  });
});
