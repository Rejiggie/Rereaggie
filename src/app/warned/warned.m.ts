export interface TimeLeft {
  unit: 'day' | 'hour' | 'minute';
  count: number;
}

/** Their server says "never" or "90061 seconds". */
export function timeLeftOf(expiration: string | undefined): TimeLeft | undefined {
  const seconds = Number(/^(\d+) seconds$/.exec(expiration ?? '')?.[1]);

  if (Number.isNaN(seconds)) return undefined;
  if (seconds >= 86_400) return { unit: 'day', count: Math.ceil(seconds / 86_400) };
  if (seconds >= 3_600) return { unit: 'hour', count: Math.ceil(seconds / 3_600) };

  return { unit: 'minute', count: Math.max(1, Math.ceil(seconds / 60)) };
}

export const pendingClose = 'Pending ban/warning';
