export type ReviewNews = { inFront: number } | { settled: 'taken' | 'refused' | 'broken' };

export function reviewNewsOf(text: string): ReviewNews | undefined {
  const news = parsed(text);

  switch (news?.type) {
    case 'progress':
      return { inFront: Math.max(0, Number(news.reviews?.[0]?.queue) || 0) };
    case 'success':
      return { settled: 'taken' };
    case 'rejected':
      return { settled: 'refused' };
    case 'error':
      return { settled: 'broken' };
    default:
      return undefined;
  }
}

function parsed(text: string): { type?: unknown; reviews?: { queue?: unknown }[] } | undefined {
  try {
    return JSON.parse(text) as { type?: unknown };
  } catch {
    return undefined;
  }
}
