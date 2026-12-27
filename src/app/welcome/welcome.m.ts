import { storedText, storeText } from 'rejiggie-client/stored/stored';

export const welcomedKey = 'rejiggie-reaggie-welcomed';

export const takeFirstVisit = (): boolean => !storedText(welcomedKey) && storeText(welcomedKey, 'yes');

export const welcomeAgain = (): boolean => storeText(welcomedKey, undefined);
