import '@angular/compiler';
import { HttpClient, HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { Injector, runInInjectionContext, ɵINJECTOR_SCOPE } from '@angular/core';
import { NEVER, Observable, of, throwError } from 'rxjs';
import { reaggieGate } from '../app/gate';
import { reaggieLive, reaggieOrigin } from '../app/origin';
import { newReaggieRoom } from '../app/making.m';
import { ReaggieServerService } from '../app/server.svc';
import { SoloRoomsService } from '../app/solo/solo-rooms.svc';

describe('ReaggieServerService', () => {
  let asked: { url: string; headers: string[] }[];
  let answer: () => Observable<unknown>;

  const start = (isLive: boolean) => {
    const ask = (url: string, options: { headers?: Record<string, string> } = {}) => {
      asked.push({ url, headers: Object.keys(options.headers ?? {}) });

      return answer();
    };
    const injector = Injector.create({
      providers: [
        { provide: ɵINJECTOR_SCOPE, useValue: 'root' },
        { provide: reaggieOrigin, useValue: 'http://localhost:4310/__reaggie' },
        { provide: reaggieLive, useValue: isLive },
        { provide: SoloRoomsService, useValue: { make: () => Promise.resolve('solo~1') } },
        {
          provide: HttpClient,
          useValue: { get: ask, post: (url: string, _: unknown, options: never) => ask(url, options) },
        },
      ],
    });

    return {
      server: runInInjectionContext(injector, () => new ReaggieServerService()),
      gate: injector.get(reaggieGate),
    };
  };
  const room = { choices: {}, name: '', address: '', tags: [], key: '', cut: {}, flips: {}, heldBack: 0 };

  beforeEach(() => {
    asked = [];
    answer = () => of({ id: 'made' });
  });

  it('names a provider to a server on this computer, and never to jiggie.fun', async () => {
    answer = () => throwError(() => new HttpErrorResponse({ status: 500 }));

    await start(false).server.make(room as never, [], []);
    await start(true).server.make(room as never, [], []);

    expect(asked).toEqual([
      { url: 'http://localhost:4310/__reaggie/api/intent', headers: ['x-asnum'] },
      { url: 'http://localhost:4310/__reaggie/api/intent', headers: [] },
    ]);
  });

  it.each([
    ['already_exists', 'A room with that address already exists.'],
    ['Need an even number of files', 'jiggie.fun wants a back of the same size for every picture.'],
    ['Too many pieces', 'jiggie.fun didn\'t make the room: "Too many pieces"'],
    ['', "Couldn't make the room."],
  ])('says why no room was made: %s', async (error, told) => {
    answer = () => of(asked.at(-1)?.url.endsWith('create-room') ? { error } : { id: 'intent' });

    const made = await start(true).server.make(room as never, [], []);

    expect(made).toEqual({ failure: expect.stringContaining(told) });
  });

  it.each([
    [413, undefined, 'jiggie.fun takes up to 64 pictures of at most 50 MB each.'],
    [400, { error: 'Invalid sizes' }, 'jiggie.fun didn\'t make the room: "Invalid sizes"'],
    [502, '<html></html>', "Couldn't make the room."],
  ])('says what is wrong when the server answers %s', async (status, error, told) => {
    answer = () => throwError(() => new HttpErrorResponse({ status, error }));

    expect(await start(true).server.make(room as never, [], [])).toEqual({ failure: told });
  });

  it('asks no server for a room that is played alone', async () => {
    expect(await start(false).server.make({ ...newReaggieRoom(), solo: true }, [], [])).toEqual({
      id: 'solo~1',
    });
    expect(asked).toEqual([]);
  });

  it('asks for file names of its own when the room self-destructs', async () => {
    answer = () => throwError(() => new HttpErrorResponse({ status: 500 }));

    await start(false).server.make({ ...room, choices: { sd: true } } as never, [], []);

    expect(asked.map(({ url }) => url)).toEqual(['http://localhost:4310/__reaggie/api/intent?sd']);
  });

  it('asks nothing more once their site itself refused', () => {
    const { server, gate } = start(true);
    const failures: number[] = [];
    const look = () =>
      server.rooms().subscribe({ error: ({ status }: HttpErrorResponse) => failures.push(status) });
    const refuse = (type: string) => () =>
      throwError(
        () => new HttpErrorResponse({ status: 403, headers: new HttpHeaders({ 'content-type': type }) }),
      );

    answer = refuse('application/json; charset=utf-8');
    look();

    expect(gate.refused()).toBe('');

    answer = refuse('text/html; charset=UTF-8');
    look();
    look();

    expect(gate.refused()).toContain('403');
    expect(failures).toEqual([403, 403, 0]);
    expect(asked).toHaveLength(2);
  });

  it('gives up on a code the server does not answer for, and makes no account of it', () => {
    jest.useFakeTimers();

    try {
      const failures: unknown[] = [];

      answer = () => NEVER;
      start(true)
        .server.account('unknown')
        .subscribe({ error: error => failures.push(error) });
      jest.advanceTimersByTime(9000);

      expect(failures).toHaveLength(1);
      expect(asked.map(({ url }) => url)).toEqual(['http://localhost:4310/__reaggie/api/token/unknown']);
    } finally {
      jest.useRealTimers();
    }
  });
});
