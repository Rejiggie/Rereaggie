import '@angular/compiler';
import { DOCUMENT, Injector, runInInjectionContext, ɵINJECTOR_SCOPE } from '@angular/core';
import { of } from 'rxjs';
import { FollowService } from '../../app/follow/follow.svc';
import { reaggieAddress, reaggieLive } from '../../app/origin';
import { ReaggieServerService } from '../../app/server.svc';

describe('FollowService', () => {
  const global = globalThis as unknown as Record<string, unknown>;
  const before = global['PushManager'];
  const line = { toJSON: () => ({ endpoint: 'https://push.example/1' }) };

  let done: unknown[];
  let asked: unknown[];
  let workers: string[];
  let held: typeof line | null;

  const start = ({ isTheirSite = true, isLive = true, hasWorkers = true, isRegistered = true } = {}) => {
    const worker = {
      pushManager: {
        subscribe: (options: unknown) => {
          done.push(options);
          held = line;

          return Promise.resolve(line);
        },
        getSubscription: () => Promise.resolve(held),
      },
    };
    const serviceWorker = {
      getRegistration: (scope?: string) => {
        asked.push(scope);

        return Promise.resolve(isRegistered ? worker : undefined);
      },
      register: (script: string) => {
        workers.push(script);
        isRegistered = true;

        return Promise.resolve(worker);
      },
      ready: Promise.resolve(worker),
    };
    const server = {
      pushKey: () => of({ vapid: 'their-key' }),
      followed: (endpoint: string) => {
        done.push(endpoint);

        return of({ following: [{ name: 'Juno' }] });
      },
      unfollow: (endpoint: string, place: number) => {
        done.push([endpoint, place]);

        return of({});
      },
    };
    const injector = Injector.create({
      providers: [
        { provide: ɵINJECTOR_SCOPE, useValue: 'root' },
        { provide: reaggieAddress, useValue: { isTheirSite } },
        { provide: reaggieLive, useValue: isLive },
        { provide: ReaggieServerService, useValue: server },
        {
          provide: DOCUMENT,
          useValue: { defaultView: { navigator: hasWorkers ? { serviceWorker } : {} } },
        },
      ],
    });

    return runInInjectionContext(injector, () => new FollowService());
  };

  beforeEach(() => {
    done = [];
    asked = [];
    workers = [];
    held = null;
    global['PushManager'] = class {};
  });

  afterEach(() => {
    if (before === undefined) delete global['PushManager'];
    else global['PushManager'] = before;
  });

  it('is there only live, in a browser that takes push messages', () => {
    expect(start().isPossible).toBe(true);
    expect(start({ isTheirSite: false }).isPossible).toBe(true);
    expect(start({ isLive: false }).isPossible).toBe(false);
    expect(start({ hasWorkers: false }).isPossible).toBe(false);

    delete global['PushManager'];
    expect(start().isPossible).toBe(false);
  });

  it('subscribes on the line of their own page there, with their key', async () => {
    await expect(start().subscribe()).resolves.toEqual({ endpoint: 'https://push.example/1' });
    expect(done).toEqual([{ applicationServerKey: 'their-key', userVisibleOnly: true }]);
    expect(asked).toEqual(['/']);
    expect(workers).toEqual([]);
  });

  it('keeps a subscription their page already made', async () => {
    held = line;

    await expect(start().subscribe()).resolves.toEqual({ endpoint: 'https://push.example/1' });
    expect(done).toEqual([]);
  });

  it('registers no worker of its own on their site', async () => {
    await expect(start({ isRegistered: false }).subscribe()).resolves.toBeUndefined();
    expect(done).toEqual([]);
  });

  it('brings a worker of its own anywhere else, with what its notices say', async () => {
    const follow = start({ isTheirSite: false, isRegistered: false });

    await expect(follow.followed()).resolves.toEqual([]);
    expect(workers).toEqual([]);

    await expect(follow.subscribe()).resolves.toEqual({ endpoint: 'https://push.example/1' });

    const [name, texts] = workers[0].split('?');

    expect(name).toBe('follow-worker.js');
    expect(Object.fromEntries(new URLSearchParams(texts))).toEqual({
      create: '{name} made a room on jiggie.fun',
      joined: '{name} joined a room on jiggie.fun',
    });
    await expect(follow.followed()).resolves.toEqual([{ name: 'Juno' }]);
    expect(asked).toEqual([undefined, undefined]);
  });

  it('asks nothing for a browser that follows nobody', async () => {
    const follow = start();

    await expect(follow.followed()).resolves.toEqual([]);
    await follow.stop(0);
    expect(done).toEqual([]);
  });

  it('reads whom this browser follows, and stops with one of them', async () => {
    const follow = start();

    held = line;

    await expect(follow.followed()).resolves.toEqual([{ name: 'Juno' }]);
    await follow.stop(2);
    expect(done).toEqual(['https://push.example/1', ['https://push.example/1', 2]]);
  });
});
