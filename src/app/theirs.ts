import { normalizeColor, normalizeName } from 'rejiggie-client/player/profile.m';
import { NamedScript } from 'rejiggie-client/scripts/named.m';
import { addScripts } from 'rejiggie-client/scripts/saved-store';
import { hashSeed } from 'rejiggie-client/shared/helpers';
import { recordOf } from 'rejiggie-client/stored/json.m';
import { storedJson, storedText, storeJson } from 'rejiggie-client/stored/stored';
import { exportedAccounts } from './accounts.m';
import { ReaggieCredentials } from './credentials';

const takenKey = 'rejiggie-reaggie-taken';
const profileKey = 'rejiggie-profile';
const secretPrefix = 'secret:';
const scriptLength = 60_000;

export function takeTheirs(credentials: ReaggieCredentials): void {
  const before = storedJson(takenKey);
  const taken = new Set<unknown>(Array.isArray(before) ? before : []);
  const accounts = exportedAccounts(storedText('tokens') ?? '');
  const secrets = storedKeys().filter(key => key.startsWith(secretPrefix) && key !== secretPrefix);

  for (const { token, name, color } of accounts) {
    if (taken.has(token) || credentials.accounts().some(account => account.token === token)) continue;

    credentials.keepAccount({ token, name: normalizeName(name), color: normalizeColor(color) });
  }

  for (const key of secrets) {
    const room = key.slice(secretPrefix.length);
    const secret = storedText(key);

    if (secret && !taken.has(key) && !credentials.secretOf(room)) credentials.keep(room, secret);
  }

  const scripts = scriptsOfTheirs(storedJson('config'));
  const keyOfScript = ({ kind, code }: NamedScript) => `script:${kind}:${hashSeed(code)}`;

  const untaken = scripts.filter(script => !taken.has(keyOfScript(script)));

  if (untaken.length) addScripts(untaken);

  if (!before) {
    const chosen = storedText('selected_token');

    if (chosen && !credentials.token && accounts.some(({ token }) => token === chosen))
      credentials.token = chosen;

    if (!credentials.bingoToken)
      credentials.bingoToken = storedText('bingotoken') || storedText('bingo_token') || '';

    if (!storedText(profileKey))
      storeJson(profileKey, {
        name: normalizeName(storedText('name')),
        color: normalizeColor(storedText('color')),
      });
  }

  storeJson(takenKey, [
    ...new Set([...taken, ...accounts.map(({ token }) => token), ...secrets, ...scripts.map(keyOfScript)]),
  ]);
}

function scriptsOfTheirs(config: unknown): NamedScript[] {
  const { distributorPreset, distributorCode, voronoiPreset, voronoiCode } = recordOf(config);
  const scripts = [
    { kind: 'spread', preset: distributorPreset, code: distributorCode },
    { kind: 'generateSites', preset: voronoiPreset, code: voronoiCode },
  ] as const;

  return scripts.flatMap(({ kind, preset, code }): NamedScript[] =>
    preset === 'custom' && typeof code === 'string' && code.trim() && code.length <= scriptLength
      ? [{ kind, name: 'jiggie.fun', code }]
      : [],
  );
}

function storedKeys(): string[] {
  try {
    return Object.keys(localStorage);
  } catch {
    return [];
  }
}
