import { scriptedAs } from 'rejiggie-client/scripts/ways.m';
import { StagedReaggie, newReaggieRoom } from '../app/making.m';
import { settingsOf, withPieces, withSettings } from '../app/new-room-settings.m';

const staged: StagedReaggie[] = [{ pieceTarget: 48, pieceAspect: 1, width: 800, height: 600 }];
const kept = (content: unknown) => JSON.parse(JSON.stringify(content)) as Record<string, unknown>;

describe('the settings of a Reaggie room', () => {
  it('takes everything along but name, address and key', () => {
    const asked = {
      ...newReaggieRoom(),
      name: 'one',
      address: 'two',
      key: 'three',
      tags: ['cats'],
      choices: { listable: true, rotation: true },
      layout: 'grid' as const,
      heldBack: 3,
    };
    const content = kept(settingsOf(asked, staged));
    const made = withSettings({ ...newReaggieRoom(), name: 'other', choices: { nsfw: true } }, content);

    expect(JSON.stringify(content)).not.toMatch(/one|two|three/);
    expect(made).toMatchObject({ name: 'other', key: '', tags: ['cats'], layout: 'grid', heldBack: 3 });
    expect(made.choices).toMatchObject({ rotation: true, nsfw: false });
    expect(withPieces([{ ...staged[0], pieceTarget: 10 }], content)[0].pieceTarget).toBe(48);
  });

  it('changes only the way the pieces lie when it holds nothing else', () => {
    const room = { ...newReaggieRoom(), layout: 'pile' as const, tags: ['cats'] };
    const scripted = scriptedAs('ring');

    expect(withSettings(room, kept({ scripted }))).toEqual({ ...room, layout: undefined, scripted });
  });
});
