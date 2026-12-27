import '@angular/compiler';
import { DOCUMENT, Injector } from '@angular/core';
import { Observable, of, throwError } from 'rxjs';
import { front, Front } from 'rejiggie-client/front/front';
import { rereaggieHome } from '../app/home';
import { InstallPrompt, offer } from '../app/install/offer';
import { reaggieFront } from '../app/reaggie-front';
import { ReaggieServerService } from '../app/server.svc';
import { WelcomeService } from '../app/welcome/welcome.svc';

const looks: (() => void)[] = [];

jest.mock('rejiggie-client/while-seen/while-seen', () => ({
  whileSeen: (_: number, look: () => void) => {
    looks.push(look);

    return () => undefined;
  },
}));

describe('the front page of Re:reaggie', () => {
  const made = (home: string, counts: () => Observable<unknown>): Front =>
    Injector.create({
      providers: [
        { provide: rereaggieHome, useValue: home },
        { provide: ReaggieServerService, useValue: { counts } },
        { provide: WelcomeService, useValue: { link: { label: "What's different" } } },
        { provide: DOCUMENT, useValue: {} },
        ...reaggieFront,
      ],
    }).get(front);

  it('keeps its comics, its rules and the way back inside, beside Re:jiggie', () => {
    expect(made('/reaggie', () => of({}))).toMatchObject({
      home: '/reaggie',
      lore: '/reaggie/lorecomics',
      rules: '/reaggie/rules',
      own: '/',
    });
  });

  it('has its comics and rules, and no Re:jiggie to go to, where it stands alone', () => {
    const { home, lore, rules, own } = made('/', () => of({}));

    expect([home, lore, rules, own]).toEqual(['/', '/lorecomics', '/rules', undefined]);
  });

  it('has its account, its puzzles and its bingo card in the footer', () => {
    const links = (home: string) => made(home, () => of({})).links?.map(({ path, label }) => [path, label]);

    expect(links('/')).toEqual([
      ['/account', 'Account'],
      ['/puzzles', 'My puzzles'],
      ['/bingo', 'Bingo'],
    ]);
    expect(links('/reaggie')?.map(([path]) => path)).toEqual([
      '/reaggie/account',
      '/reaggie/puzzles',
      '/reaggie/bingo',
    ]);
  });

  it('has what is about this page together, and beside it what is about jiggie.fun', () => {
    const groups = made('/', () => of({})).groups?.map(({ name, links }) => [
      name,
      ...links.map(({ path, href, label }) => `${label} ${path ?? href ?? ''}`),
    ]);

    expect(groups).toEqual([
      [
        'Re:reaggie',
        'Code https://github.com/Rejiggie/Rereaggie',
        "What's different ",
        'Feedback room /rereaggie-feedback',
      ],
      [
        'Reaggie',
        'jiggie.fun https://jiggie.fun',
        'Code https://git.coom.tech/coomdev/reaggie',
        'Contact mailto:jiggie-contact@proton.me',
        'X https://x.com/jiggiefun',
        'Discord https://discord.gg/DyDcXWfaWc',
      ],
    ]);
  });

  it('has a row to install it, only while the browser can', () => {
    const page = made('/', () => of({}));
    const labels = () => page.groups?.[0].links.map(({ label }) => label);

    offer.set({} as InstallPrompt);
    expect(labels()).toEqual(['Code', "What's different", 'Feedback room', 'Install as an app']);

    offer.set(undefined);
    expect(labels()).toEqual(['Code', "What's different", 'Feedback room']);
  });

  it('counts what their server counts, and again while somebody looks', () => {
    let players = 34;
    const answer = () => of({ active: 12, unique_players: players, freespace: '123G' });
    const counts = jest.fn<Observable<unknown>, []>(answer);
    const { figures } = made('/reaggie', counts);

    expect(figures?.()).toEqual({ rooms: 12, players: 34, freeSpace: '123 GB' });
    figures?.();
    expect(counts).toHaveBeenCalledTimes(1);

    players = 35;
    looks.at(-1)?.();
    expect(figures?.()).toMatchObject({ players: 35 });

    counts.mockReturnValueOnce(throwError(() => new Error('away')));
    looks.at(-1)?.();
    expect(figures?.()).toMatchObject({ players: 35 });

    looks.at(-1)?.();
    expect(counts).toHaveBeenCalledTimes(4);
  });

  it('counts nothing where their server does not say', () => {
    expect(made('/reaggie', () => throwError(() => new Error('away'))).figures?.()).toBeUndefined();
    expect(made('/reaggie', () => of({ announcement: 'Tea' })).figures?.()).toBeUndefined();
  });
});
