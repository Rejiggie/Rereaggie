import { signal } from '@angular/core';

export interface InstallPrompt extends Event {
  prompt(): Promise<unknown>;
}

export const offer = signal<InstallPrompt | undefined>(undefined);

/** The browser offers it once, as soon as the page is loaded: that is before the app can hear it. */
export function hearOffer(view: EventTarget) {
  view.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    offer.set(event as InstallPrompt);
  });
  view.addEventListener('appinstalled', () => offer.set(undefined));
}
