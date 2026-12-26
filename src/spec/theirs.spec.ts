import { takeTheirs } from '../app/theirs';
import { ReaggieCredentials } from '../app/credentials';

const theirs = {
  name: 'Juno',
  color: '#ff8800',
  tokens: JSON.stringify([
    { name: 'main', val: 'code-one', username: 'Juno', color: '#ff8800' },
    { name: 'other', val: 'code-two', username: 'Vesper', color: '#00aaff' },
  ]),
  selected_token: 'code-two',
  bingotoken: 'card-code',
  'secret:AbCdEf': 'host-secret',
  adminsecret: 'never-read',
  config: '{"renderer":"webgl"}',
};

const stored = () => ({ ...localStorage }) as Record<string, string>;

const theirsNow = () =>
  Object.fromEntries(Object.entries(stored()).filter(([key]) => !key.startsWith('rejiggie-')));

function start(): ReaggieCredentials {
  const credentials = new ReaggieCredentials();

  takeTheirs(credentials);

  return credentials;
}

function store(entries: Record<string, string>) {
  const held: Record<string, string> = { ...entries };
  const methods = {
    getItem: (key: string) => held[key] ?? null,
    setItem: (key: string, value: string) => void (held[key] = value),
    removeItem: (key: string) => void delete held[key],
  };

  for (const [name, value] of Object.entries(methods))
    Object.defineProperty(held, name, { value, enumerable: false });

  Object.assign(globalThis, { localStorage: held });
}

describe("what jiggie.fun's own page keeps in the same browser", () => {
  beforeEach(() => store(theirs));

  it('is there on the first visit: accounts, the one in use, the bingo card, rooms made and name', () => {
    const credentials = start();

    expect(credentials.accounts().map(({ token, name }) => [token, name])).toEqual([
      ['code-one', 'Juno'],
      ['code-two', 'Vesper'],
    ]);
    expect(credentials.token).toBe('code-two');
    expect(credentials.bingoToken).toBe('card-code');
    expect(credentials.secretOf('AbCdEf')).toBe('host-secret');
    expect(JSON.parse(stored()['rejiggie-profile'])).toMatchObject({ name: 'Juno', color: '#ff8800' });
  });

  it('is never changed, and the secret of its admins is not taken', () => {
    const credentials = start();

    credentials.token = '';
    credentials.dropAccount('code-one');
    credentials.forgetRoom('AbCdEf');
    start();

    expect(theirsNow()).toEqual(theirs);
    expect(JSON.stringify(stored()).split('never-read')).toHaveLength(2);
  });

  it('is taken once: an account or room removed here stays away, a new one there still comes', () => {
    const credentials = start();

    credentials.dropAccount('code-one');
    credentials.forgetRoom('AbCdEf');
    localStorage.setItem('tokens', JSON.stringify([{ val: 'code-one' }, { val: 'code-three' }]));
    localStorage.setItem('secret:GhIjKl', 'second-secret');

    const later = start();

    expect(later.accounts().map(({ token }) => token)).toEqual(['code-two', 'code-three']);
    expect(later.secretOf('AbCdEf')).toBe('');
    expect(later.secretOf('GhIjKl')).toBe('second-secret');
  });

  it('may be missing or broken', () => {
    store({ tokens: '{not json', selected_token: 'gone' });

    const credentials = start();

    expect(credentials.accounts()).toEqual([]);
    expect(credentials.token).toBe('');
  });

  it('includes the scripts a player wrote there, once, and leaves their settings alone', () => {
    const config = JSON.stringify({
      distributorPreset: 'custom',
      distributorCode: 'export default function (ps) { return ps; }',
      voronoiPreset: 'grid',
      voronoiCode: 'function generateSites() { return []; }',
    });

    store({ ...theirs, config });
    start();

    const code = JSON.parse(config).distributorCode;
    const kept = [
      {
        kind: 'spread',
        name: 'jiggie.fun',
        script: JSON.stringify({ parts: [{ id: 0, script: { preset: 'own', code } }] }),
      },
    ];

    expect(JSON.parse(stored()['rejiggie-saved-scripts'])).toEqual(kept);
    expect(stored()['config']).toBe(config);

    localStorage.setItem('rejiggie-saved-scripts', '[]');
    start();

    expect(stored()['rejiggie-saved-scripts']).toBe('[]');
  });
});
