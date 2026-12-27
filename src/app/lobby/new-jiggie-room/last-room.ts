import { jsonOf, recordOf } from 'rejiggie-client/stored/json.m';
import { storeJson, storedJson } from 'rejiggie-client/stored/stored';

type Settings = Record<string, unknown>;

const lastRoomKey = 'rejiggie-reaggie-last-settings';
const unmadeRoomKey = 'rejiggie-reaggie-unmade-settings';

export const lastRoom = () => settingsIn(storedJson(lastRoomKey));

export const keepLastRoom = (settings: Settings) => void storeJson(lastRoomKey, settings);

export function unmadeRoom(): Settings | undefined {
  try {
    return settingsIn(jsonOf(sessionStorage.getItem(unmadeRoomKey)));
  } catch {
    return undefined;
  }
}

export function keepUnmadeRoom(settings: Settings | undefined) {
  try {
    if (settings) sessionStorage.setItem(unmadeRoomKey, JSON.stringify(settings));
    else sessionStorage.removeItem(unmadeRoomKey);
  } catch {
    // The settings then last as long as the form.
  }
}

function settingsIn(held: unknown): Settings | undefined {
  const settings = recordOf(held);

  return Object.keys(settings).length ? settings : undefined;
}
