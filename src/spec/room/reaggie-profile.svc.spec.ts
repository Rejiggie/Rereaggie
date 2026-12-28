import '@angular/compiler';
import { ApplicationRef, DOCUMENT, createEnvironmentInjector } from '@angular/core';
import { createApplication } from '@angular/platform-browser';
import { ReaggieAccount } from '../../app/accounts.m';
import { reaggieCredentials } from '../../app/credentials';
import { ReaggieProfileService } from '../../app/room/reaggie-profile.svc';

describe("a player's name and color in a room of jiggie.fun", () => {
  let app: ApplicationRef;
  let account: ReaggieAccount | undefined;
  let stored: Record<string, string>;

  const keepAccount = jest.fn();
  const storage = {
    getItem: (key: string) => stored[key] ?? null,
    setItem: (key: string, value: string) => (stored[key] = value),
    removeItem: (key: string) => delete stored[key],
  };

  function profile() {
    const service = createEnvironmentInjector(
      [
        ReaggieProfileService,
        { provide: reaggieCredentials, useValue: { account: () => account, keepAccount } },
      ],
      app.injector,
    ).get(ReaggieProfileService);

    service.load(true);

    return service;
  }

  beforeAll(async () => {
    stored = {};
    Object.assign(globalThis, {
      localStorage: storage,
      sessionStorage: storage,
      window: { addEventListener: jest.fn() },
      document: {},
    });
    app = await createApplication({ providers: [{ provide: DOCUMENT, useValue: {} }] });
  });

  beforeEach(() => {
    account = undefined;
    stored = {};
    keepAccount.mockReset();
  });

  afterAll(() => {
    app.destroy();
    ['localStorage', 'sessionStorage', 'window', 'document'].forEach(name =>
      Reflect.deleteProperty(globalThis, name),
    );
  });

  it("is jiggie.fun's own for a newcomer until they choose", () => {
    const service = profile();

    expect(service.shown()).toMatchObject({ name: 'Anonymous', color: '#ff5bb6' });
    expect([service.name(), service.color()]).toEqual(['', '']);

    service.set('Juno', '#46baff');
    expect(service.shown()).toMatchObject({ name: 'Juno', color: '#46baff' });

    service.set('', '#46baff');
    expect(service.shown()).toMatchObject({ name: 'Anonymous', color: '#46baff' });
  });

  it('comes from the account, and from the usual profile where the account has none', () => {
    stored['rejiggie-profile'] = JSON.stringify({ name: 'Juno', color: '' });
    account = { token: 'key', name: '', color: '#46baff' };

    const service = profile();

    expect(service.shown()).toMatchObject({ name: 'Juno', color: '#46baff' });

    service.set('Vesper', '#ff5bb6');
    expect(keepAccount).toHaveBeenCalledWith({ token: 'key', name: 'Vesper', color: '' });
    expect(service.shown()).toMatchObject({ name: 'Vesper', color: '#ff5bb6' });
  });
});
