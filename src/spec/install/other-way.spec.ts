import '@angular/compiler';
import { DOCUMENT, Injector, runInInjectionContext } from '@angular/core';
import { injectOtherWay } from '../../app/install/other-way';

describe('the other way to show the page of the program', () => {
  const linksIn = ({ isProgram = true, isTab = false } = {}) => {
    const wanted: unknown[] = [];
    const page = Object.assign(new EventTarget(), {
      querySelector: () => (isProgram ? {} : null),
      defaultView: { matchMedia: () => ({ matches: isTab }) },
    });

    page.addEventListener('rereaggie:open-in', event => wanted.push((event as CustomEvent).detail));

    const links = runInInjectionContext(
      Injector.create({ providers: [{ provide: DOCUMENT, useValue: page }] }),
      injectOtherWay,
    );

    links[0]?.act?.();

    return [...links.map(({ label }) => label), ...wanted];
  };

  it('is a tab for its window, and a window for a tab', () => {
    expect(linksIn()).toEqual(['Open in a browser tab', 'tab']);
    expect(linksIn({ isTab: true })).toEqual(['Open in its own window', 'window']);
  });

  it('is only there in the program', () => {
    expect(linksIn({ isProgram: false })).toEqual([]);
  });
});
