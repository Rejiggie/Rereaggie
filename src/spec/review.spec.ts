import { ReviewProblem, reviewed } from '../app/review';

class FakeLine {
  static last: FakeLine;

  onmessage?: (event: { data: string }) => void;
  onerror?: () => void;
  closed = false;

  constructor(readonly url: string) {
    FakeLine.last = this;
  }

  close() {
    this.closed = true;
  }

  say(news: unknown) {
    this.onmessage?.({ data: typeof news === 'string' ? news : JSON.stringify(news) });
  }
}

describe('waiting for a picture to be checked', () => {
  const before = globalThis.EventSource;

  beforeEach(() => Object.assign(globalThis, { EventSource: FakeLine }));
  afterEach(() => Object.assign(globalThis, { EventSource: before }));

  it('tells how many are in front, until it is taken', async () => {
    const seen: number[] = [];
    const done = reviewed('/api/track/x', inFront => seen.push(inFront));

    FakeLine.last.say({ type: 'progress', reviews: [{ queue: 3 }] });
    FakeLine.last.say('nonsense');
    FakeLine.last.say({ type: 'progress' });
    FakeLine.last.say({ type: 'success' });

    await expect(done).resolves.toBeUndefined();
    expect(seen).toEqual([3, 0]);
    expect(FakeLine.last.closed).toBe(true);
  });

  it('fails when it is refused, and when the line breaks', async () => {
    const refused = reviewed('/api/track/x', () => undefined);

    FakeLine.last.say({ type: 'rejected' });
    await expect(refused).rejects.toEqual(new ReviewProblem('refused'));

    const broken = reviewed('/api/track/x', () => undefined);

    FakeLine.last.onerror?.();
    await expect(broken).rejects.toEqual(new ReviewProblem('broken'));
  });
});
