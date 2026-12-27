import { Emote, emoteAliases, keyOf, MessagePart } from 'rejiggie-client/emote/emote.m';
import { theirEmotes } from './emote-names';

const side = 128;

export function reaggieEmotesOf(held: readonly Emote[], origin: string): Emote[] {
  const byKey = new Map(held.flatMap(emote => emote.keys.map(key => [key, emote] as const)));

  return theirEmotes
    .map(name => {
      const ours = byKey.get(keyOf(name));

      return ours
        ? { ...ours, name }
        : { name, url: `${origin}/${name}.webp`, width: side, height: side, keys: [keyOf(name)] };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Their page knows an emote only by its exact name. */
export function asReaggieShows(parts: readonly MessagePart[]): MessagePart[] {
  return parts.map(part =>
    part.emote && part.text !== `:${part.emote.name}:` ? { ...part, emote: undefined } : part,
  );
}

const reaggieByName = new Map<string, string>([
  ...theirEmotes.map(name => [keyOf(name), name] as const),
  ...Object.entries(emoteAliases)
    .filter(([theirs]) => theirEmotes.includes(theirs))
    .map(([theirs, ours]) => [keyOf(ours), theirs] as const),
]);

export function toReaggieEmotes(text: string): string {
  return text.replace(/:([\w-]+):/g, (code, name: string) => {
    const theirs = reaggieByName.get(keyOf(name));

    return theirs ? `:${theirs}:` : code;
  });
}

const maxBurst = 5;

const pictograph = /\p{Emoji_Presentation}|\p{Emoji}\uFE0F/u.source;
const burstPart = new RegExp(`:[A-Za-z0-9_]+:|${pictograph}`, 'gu');

export function burstOf(text: string): string[] | undefined {
  const parts = text.match(burstPart) ?? [];
  const known = parts.every(part => !part.startsWith(':') || reaggieByName.has(keyOf(part.slice(1, -1))));

  if (!parts.length || parts.length > maxBurst || !known) return undefined;

  return text.replace(burstPart, '').trim() ? undefined : parts;
}
