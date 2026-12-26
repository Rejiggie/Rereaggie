import {
  accountsOf,
  eventsOf,
  exportOf,
  exportedAccounts,
  followsUnasked,
  newCodeOf,
  withAccount,
  withEvent,
} from '../app/accounts.m';

describe('the accounts a browser keeps', () => {
  const juno = { token: 'juno code', name: 'Juno', color: '#ff5bb6' };

  it('reads what was written, and leaves out what is no account', () => {
    expect(accountsOf(JSON.stringify([juno, null, { name: 'no code' }, { token: 'bare' }]))).toEqual([
      juno,
      { token: 'bare', name: '', color: '' },
    ]);
    expect(accountsOf('')).toEqual([]);
    expect(accountsOf('{"token":"x"}')).toEqual([]);
    expect(accountsOf('no json')).toEqual([]);
  });

  it('writes them as jiggie.fun does, and reads them back', () => {
    const written = exportOf([juno]);

    expect(JSON.parse(written)).toEqual([
      { name: 'Juno', val: 'juno code', username: 'Juno', color: '#ff5bb6' },
    ]);
    expect(exportedAccounts(written)).toEqual([juno]);
  });

  it('puts a known code in its place and a new one at the end', () => {
    const vesper = { token: 'vesper code', name: '', color: '' };

    expect(withAccount([juno, vesper], { ...juno, name: 'J' })).toEqual([{ ...juno, name: 'J' }, vesper]);
    expect(withAccount([juno], vesper)).toEqual([juno, vesper]);
  });

  it("takes what jiggie.fun's page exports, and no other text", () => {
    const exported = [{ name: 'My Setup 1', val: 'juno code', username: 'Juno', color: '#ff5bb6' }, null, {}];

    expect(exportedAccounts(JSON.stringify(exported, null, 2))).toEqual([juno]);
    expect(exportedAccounts('juno code')).toEqual([]);
    expect(exportedAccounts('[no json')).toEqual([]);
    expect(exportedAccounts('[1, 2]')).toEqual([]);
  });

  it('makes a code of one letter or digit for each random byte', () => {
    expect(newCodeOf(new Uint8Array([0, 31, 32, 255]))).toBe('0v0v');
  });
});

describe('who may follow', () => {
  it('reads and changes the bits of the server', () => {
    expect(eventsOf(0b1010)).toEqual(['newPrivate', 'joinPrivate']);
    expect(withEvent(0b0010, 'newPublic', true)).toBe(0b0011);
    expect(withEvent(0b0011, 'newPrivate', false)).toBe(0b0001);
  });

  it('lets someone in unasked only for what everybody may follow, and always lets them stop', () => {
    expect(followsUnasked(0b0011, 0b0111)).toBe(true);
    expect(followsUnasked(0b1001, 0b0111)).toBe(false);
    expect(followsUnasked(0b0001, 0)).toBe(false);
    expect(followsUnasked(0, 0)).toBe(true);
  });
});
