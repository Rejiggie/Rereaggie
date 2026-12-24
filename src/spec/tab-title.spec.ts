import '@angular/compiler';
import {
  ApplicationRef,
  DOCUMENT,
  EnvironmentInjector,
  createEnvironmentInjector,
  runInInjectionContext,
  signal,
} from '@angular/core';
import { createApplication } from '@angular/platform-browser';
import { showTabTitle } from '../app/tab-title';

describe('the name of the browser tab', () => {
  const tab = { title: '' };
  let app: ApplicationRef;

  const open = (room?: () => string | undefined): EnvironmentInjector => {
    const page = createEnvironmentInjector([], app.injector);

    runInInjectionContext(page, () => showTabTitle(room));
    app.tick();

    return page;
  };

  beforeAll(async () => {
    Object.assign(globalThis, { document: tab });
    app = await createApplication({ providers: [{ provide: DOCUMENT, useValue: tab }] });
  });

  beforeEach(() => (tab.title = 'Re:jiggie'));
  afterAll(() => {
    app.destroy();
    Reflect.deleteProperty(globalThis, 'document');
  });

  it('is Re:reaggie on its pages and Re:jiggie again after them', () => {
    const page = open();

    expect(tab.title).toBe('Re:reaggie');

    page.destroy();

    expect(tab.title).toBe('Re:jiggie');
  });

  it('starts with the name of the room once that is known, and follows it', () => {
    const name = signal<string | undefined>(undefined);
    const page = open(name);

    expect(tab.title).toBe('Re:reaggie');

    name.set('Quiet harbor');
    app.tick();

    expect(tab.title).toBe('Quiet harbor · Re:reaggie');

    name.set('Loud harbor');
    app.tick();

    expect(tab.title).toBe('Loud harbor · Re:reaggie');

    page.destroy();

    expect(tab.title).toBe('Re:jiggie');
  });

  it('goes from a room to the overview and back to Re:jiggie', () => {
    open(() => 'Quiet harbor').destroy();

    const overview = open();

    expect(tab.title).toBe('Re:reaggie');

    overview.destroy();

    expect(tab.title).toBe('Re:jiggie');
  });
});
