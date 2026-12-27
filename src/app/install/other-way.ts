import { DOCUMENT, inject } from '@angular/core';
import { faUpRightFromSquare, faWindowMaximize } from '@fortawesome/free-solid-svg-icons';
import type { FrontLink } from './install-links';

/** The program names the site of the rooms in the page, and listens for this event. */
export function injectOtherWay(): readonly FrontLink[] {
  const page = inject(DOCUMENT);

  if (!page.querySelector?.('meta[name="reaggie-site"]')) return [];

  const isTab = !!page.defaultView?.matchMedia('(display-mode: browser)').matches;
  const act = () =>
    void page.dispatchEvent(new CustomEvent('rereaggie:open-in', { detail: isTab ? 'window' : 'tab' }));

  return isTab
    ? [{ act, icon: faWindowMaximize, label: $localize`:@@program.inWindow:Open in its own window` }]
    : [{ act, icon: faUpRightFromSquare, label: $localize`:@@program.inTab:Open in a browser tab` }];
}
