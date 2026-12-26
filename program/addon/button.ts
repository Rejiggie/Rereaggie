import { isOf, placeOf } from './room.ts';

interface Tab {
  id?: number;
  url?: string;
}

interface Heard<T extends unknown[] = []> {
  addListener(act: (...given: T) => void): void;
}

declare const site: string;
declare const chrome: {
  action: { onClicked: Heard<[Tab]> };
  runtime: { onInstalled: Heard; onStartup: Heard; getURL(path: string): string };
  tabs: {
    update(id: number, to: { url: string }): Promise<unknown>;
    create(as: { url: string }): Promise<unknown>;
  };
  declarativeNetRequest: { updateSessionRules(change: object): Promise<void> };
};

const page = chrome.runtime.getURL('rereaggie/index.html');

chrome.action.onClicked.addListener(({ id, url }) => {
  const address = page + placeOf(url, site);

  void (id !== undefined && isOf(url, site)
    ? chrome.tabs.update(id, { url: address })
    : chrome.tabs.create({ url: address }));
});

/** A film becomes pieces only when its site says that this page may read it. */
function letFilmsIn() {
  void chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [1],
    addRules: [
      {
        id: 1,
        condition: {
          requestDomains: [new URL(site).hostname],
          initiatorDomains: [new URL(page).hostname],
          resourceTypes: ['media'],
        },
        action: {
          type: 'modifyHeaders',
          responseHeaders: [{ header: 'access-control-allow-origin', operation: 'set', value: '*' }],
        },
      },
    ],
  });
}

chrome.runtime.onInstalled.addListener(letFilmsIn);
chrome.runtime.onStartup.addListener(letFilmsIn);
