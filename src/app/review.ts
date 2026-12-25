import { reviewNewsOf } from './review.m';

export type ReviewEnd = 'refused' | 'broken';

export class ReviewProblem extends Error {
  constructor(readonly end: ReviewEnd) {
    super(end);
  }
}

export function reviewed(url: string, onQueue: (inFront: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const line = new EventSource(url);
    const end = (act: () => void) => {
      line.close();
      act();
    };

    line.onerror = () => end(() => reject(new ReviewProblem('broken')));
    line.onmessage = ({ data }: MessageEvent<string>) => {
      const news = reviewNewsOf(data);

      if (!news) return;
      if ('inFront' in news) return onQueue(news.inFront);

      const { settled } = news;

      end(() => (settled === 'taken' ? resolve() : reject(new ReviewProblem(settled))));
    };
  });
}
