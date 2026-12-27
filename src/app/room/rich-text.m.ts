import { MessagePart } from 'rejiggie-client/emote/emote.m';

const token = /\b(https?:\/\/\S+)|\|\|(?!\s)(.+?)(?<!\s)\|\|/g;

export function richPartsOf(text: string, plainPartsOf: (text: string) => MessagePart[]): MessagePart[] {
  const lines = text
    .trim()
    .replace(/\n{3,}/g, '\n\n')
    .split('\n');

  return lines.flatMap((line, at) => {
    const parts = partsOfLine(line, plainPartsOf);
    const shown = line.trimStart().startsWith('>') ? parts.map(part => ({ ...part, quoted: true })) : parts;

    return at ? [{ text: '\n' }, ...shown] : shown;
  });
}

function partsOfLine(line: string, plainPartsOf: (text: string) => MessagePart[]): MessagePart[] {
  const parts: MessagePart[] = [];
  let end = 0;

  for (const found of line.matchAll(token)) {
    const [whole, link, hidden] = found;

    if (found.index > end) parts.push(...plainPartsOf(line.slice(end, found.index)));

    parts.push(link ? { text: link, link } : { text: hidden, hidden: true });
    end = found.index + whole.length;
  }

  return end < line.length ? [...parts, ...plainPartsOf(line.slice(end))] : parts;
}
