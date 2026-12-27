import { richPartsOf } from '../../app/room/rich-text.m';

const partsOf = (text: string) => richPartsOf(text, plain => [{ text: plain }]);

describe('richPartsOf', () => {
  it('finds links and hidden parts between the text', () => {
    expect(partsOf('see https://example.test/a?b=1 or ||the end||.')).toEqual([
      { text: 'see ' },
      { text: 'https://example.test/a?b=1', link: 'https://example.test/a?b=1' },
      { text: ' or ' },
      { text: 'the end', hidden: true },
      { text: '.' },
    ]);
  });

  it('hides nothing between bars with a space on their inside', () => {
    expect(partsOf('a || b || c')).toEqual([{ text: 'a || b || c' }]);
  });

  it('makes no link of another kind of address', () => {
    expect(partsOf('javascript:alert(1)')).toEqual([{ text: 'javascript:alert(1)' }]);
  });

  it('quotes only the lines that start with ">"', () => {
    expect(partsOf('> so\nno')).toEqual([{ text: '> so', quoted: true }, { text: '\n' }, { text: 'no' }]);
  });

  it('keeps at most one empty line in a row', () => {
    expect(
      partsOf('a\n\n\n\nb')
        .map(({ text }) => text)
        .join(''),
    ).toBe('a\n\nb');
  });
});
