import { ReaggieCredentials } from '../app/credentials';

class MemoryStorage {
  private readonly _held = new Map<string, string>();

  getItem = (key: string) => this._held.get(key) ?? null;
  setItem = (key: string, value: string) => void this._held.set(key, value);
  removeItem = (key: string) => void this._held.delete(key);
}

describe('what this browser keeps for a Reaggie server', () => {
  beforeEach(() => Object.assign(globalThis, { localStorage: new MemoryStorage() }));

  it('tells of a full line once, and of the next ones again', () => {
    const credentials = new ReaggieCredentials();

    expect(credentials.newLines('juno card', [])).toEqual([]);
    expect(credentials.newLines('juno card', ['row1'])).toEqual(['row1']);
    expect(credentials.newLines('juno card', ['row1'])).toEqual([]);
    expect(new ReaggieCredentials().newLines('juno card', ['row1', 'column2'])).toEqual(['column2']);
  });

  it('tells again after the server started all squares over, and of another card', () => {
    const credentials = new ReaggieCredentials();

    credentials.newLines('juno card', ['row1']);
    expect(credentials.newLines('juno card', [])).toEqual([]);
    expect(credentials.newLines('juno card', ['row1'])).toEqual(['row1']);
    expect(credentials.newLines('vesper card', ['row1'])).toEqual(['row1']);
  });
});

describe('rooms reported from here', () => {
  beforeEach(() => Object.assign(globalThis, { localStorage: new MemoryStorage() }));

  it('are known again later, the newest two hundred', () => {
    const credentials = new ReaggieCredentials();

    for (let room = 0; room <= 200; room++) credentials.markReported(`room${room}`);

    const later = new ReaggieCredentials();

    expect(later.hasReported('room200')).toBe(true);
    expect(later.hasReported('room1')).toBe(true);
    expect(later.hasReported('room0')).toBe(false);
  });
});

describe('what another tab changes', () => {
  let told: (event: { key: string | null }) => void;

  beforeEach(() =>
    Object.assign(globalThis, {
      localStorage: new MemoryStorage(),
      addEventListener: (_type: string, listener: typeof told) => (told = listener),
    }),
  );

  afterEach(() => Object.assign(globalThis, { addEventListener: undefined }));

  it('is an account or whom it mutes, and not a bingo card', () => {
    const credentials = new ReaggieCredentials();

    localStorage.setItem('rejiggie-reaggie-bingo-token', 'juno card');
    told({ key: 'rejiggie-reaggie-bingo-token' });

    expect(credentials.changedElsewhere()).toBe(0);
    expect(credentials.bingoToken).toBe('juno card');

    localStorage.setItem('rejiggie-reaggie-token', 'spec-account');
    told({ key: 'rejiggie-reaggie-token' });

    expect(credentials.changedElsewhere()).toBe(1);
    expect(credentials.token).toBe('spec-account');
  });
});

describe('the accounts of this browser', () => {
  beforeEach(() => Object.assign(globalThis, { localStorage: new MemoryStorage() }));

  it('counts a code that was only typed in before as an account', () => {
    localStorage.setItem('rejiggie-reaggie-token', 'old code');

    const credentials = new ReaggieCredentials();

    expect(credentials.accounts()).toEqual([{ token: 'old code', name: '', color: '' }]);
    expect(credentials.account()?.token).toBe('old code');
  });

  it('goes on without an account once the one in use is taken off', () => {
    const credentials = new ReaggieCredentials();

    credentials.keepAccount({ token: 'juno code', name: 'Juno', color: '' });
    credentials.keepAccount({ token: 'vesper code', name: 'Vesper', color: '' });
    credentials.token = 'juno code';
    credentials.dropAccount('juno code');

    expect(credentials.account()).toBeUndefined();
    expect(new ReaggieCredentials().accounts().map(({ name }) => name)).toEqual(['Vesper']);
  });

  it('lists the rooms it has rights in, the newest first, and forgets one', () => {
    const credentials = new ReaggieCredentials();

    credentials.keep('older', 'a');
    credentials.keep('newer', 'b');
    expect(credentials.roomsNewestFirst()).toEqual(['newer', 'older']);

    credentials.forgetRoom('newer');
    expect(credentials.secretOf('newer')).toBe('');
    expect(credentials.secretOf('older')).toBe('a');
  });
});
