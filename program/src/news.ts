import type { News } from './in-page.ts';

/** The project's page for its newest release answers with the address of that release, which ends in its version. */
export async function newsFrom(releases: string, mine: string): Promise<News | undefined> {
  if (!releases) return undefined;

  try {
    const answer = await fetch(`${releases}/latest`, {
      redirect: 'manual',
      headers: { 'user-agent': 'rereaggie' },
      signal: AbortSignal.timeout(10_000),
    });
    const address = answer.headers.get('location') ?? '';
    const version = /\/v?(\d+(?:\.\d+)*)$/.exec(address)?.[1];

    return version && address.startsWith(`${releases}/`) && isNewer(version, mine)
      ? { version, address }
      : undefined;
  } catch {
    return undefined;
  }
}

export function isNewer(version: string, than: string): boolean {
  const [one, other] = [version, than].map(text => text.split('.').map(Number));

  for (let at = 0; at < Math.max(one!.length, other!.length); at++) {
    const difference = (one![at] ?? 0) - (other![at] ?? 0);

    if (difference) return difference > 0;
  }

  return false;
}
