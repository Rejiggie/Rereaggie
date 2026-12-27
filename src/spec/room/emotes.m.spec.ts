import { emotesOf, indexOf, partsOf } from 'rejiggie-client/emote/emote.m';
import { theirEmotes } from '../../app/room/emote-names';
import { asReaggieShows, burstOf, reaggieEmotesOf, toReaggieEmotes } from '../../app/room/emotes.m';

describe('emotes of a Reaggie room', () => {
  it('sends an emote under the name Reaggie knows', () => {
    expect(toReaggieEmotes('gz :jig-chan-gg: :catjam: :gie-chan-salute:')).toBe(
      'gz :gg: :catJAM: :gie-chan-salute:',
    );
  });

  it('knows a message of nothing but emotes', () => {
    expect(burstOf(':gg: 🎉')).toHaveLength(2);
    expect(burstOf('gz :gg:')).toBeUndefined();
    expect(burstOf('12')).toBeUndefined();
    expect(burstOf(':nosuchemote:')).toBeUndefined();
    expect(burstOf(':gg::gg::gg::gg::gg::gg:')).toBeUndefined();
  });

  const held = emotesOf({
    'catJAM.png': { files: [{ file: 'catJAM-1.webp', width: 64, height: 64 }] },
    'jig-chan-gg.webp': { files: [{ file: 'jig-chan-gg-1.webp', width: 64, height: 64 }] },
    'pupcry.webp': { files: [{ file: 'pupcry-1.webp', width: 64, height: 64 }] },
    'gie-chan-salute.webp': { files: [{ file: 'gie-chan-salute-1.webp', width: 64, height: 64 }] },
  } as never);
  const all = reaggieEmotesOf(held, 'http://localhost:5080');
  const shown = (text: string) => asReaggieShows(partsOf(text, indexOf(all)));

  it('offers the emotes of jiggie.fun and none of our own, under their names', () => {
    const names = all.map(({ name }) => name);

    expect(names).toEqual(expect.arrayContaining(['catJAM', 'gg', 'pupcry', 'waah']));
    expect([...names].sort()).toEqual([...theirEmotes].sort());
    expect(names.filter(name => name.includes('-'))).toEqual([]);
    expect(new Set(names).size).toBe(names.length);
    expect(all.find(({ name }) => name === 'gg')?.url).toBe('assets/emotes/jig-chan-gg-1.webp');
    expect(all.find(({ name }) => name === 'waah')?.url).toBe('http://localhost:5080/waah.webp');
  });

  it('sends every emote it offers under its own name', () => {
    for (const { name } of all) expect(toReaggieEmotes(`:${name}:`)).toBe(`:${name}:`);

    expect(burstOf(':pupcry:')).toHaveLength(1);
  });

  it('shows a line as jiggie.fun shows it', () => {
    expect(shown('ha :gg:').map(({ emote }) => emote?.name)).toEqual([undefined, 'gg']);
    expect(shown(':jig-chan-gg:')[0].emote).toBeUndefined();
    expect(shown(':gie-chan-salute:')[0].emote).toBeUndefined();
    expect(shown(':catjam:')[0].emote).toBeUndefined();
    expect(shown(':catJAM:')[0].emote).toBeDefined();
  });
});
