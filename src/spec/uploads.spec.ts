import '@angular/compiler';
import { HttpClient, HttpResponse } from '@angular/common/http';
import { Injector, runInInjectionContext, ɵINJECTOR_SCOPE } from '@angular/core';
import { NEVER, Observable, of } from 'rxjs';
import { newReaggieRoom } from '../app/making.m';
import { reaggieLive, reaggieOrigin } from '../app/origin';
import { ReaggieServerService } from '../app/server.svc';
import { SoloRoomsService } from '../app/solo/solo-rooms.svc';
import { laid } from './laid';

jest.mock('rejiggie-client/tabletop/surface/picture-store', () => ({
  heldVideo: () => undefined,
  pictureFile: () => Promise.resolve(new Blob(['picture'], { type: 'image/webp' })),
}));
jest.mock('rejiggie-client/tabletop/surface/picture-fit', () => ({
  compressed: () => Promise.resolve(new Blob(['small'], { type: 'image/webp' })),
}));

class FakeCanvas {
  constructor(
    readonly width: number,
    readonly height: number,
  ) {}

  getContext() {
    return { translate: jest.fn(), rotate: jest.fn(), drawImage: jest.fn() };
  }
}

describe('the pictures of a new room', () => {
  const faked = globalThis as Record<string, unknown>;

  beforeEach(() => {
    faked['OffscreenCanvas'] = FakeCanvas;
    faked['createImageBitmap'] = () => Promise.resolve({ width: 800, height: 600, close: jest.fn() });
  });

  afterEach(() => {
    delete faked['OffscreenCanvas'];
    delete faked['createImageBitmap'];
  });

  const puzzle = { pieceTarget: 4, pieceAspect: 1, width: 800, height: 600, picture: 'one' };
  const serverWith = (post: (url: string, form: FormData) => Observable<unknown>) => {
    const injector = Injector.create({
      providers: [
        { provide: ɵINJECTOR_SCOPE, useValue: 'root' },
        { provide: reaggieOrigin, useValue: 'http://localhost:4310/__reaggie' },
        { provide: reaggieLive, useValue: false },
        { provide: SoloRoomsService, useValue: {} },
        { provide: HttpClient, useValue: { get: () => of({ id: 'intent' }), post } },
      ],
    });

    return runInInjectionContext(injector, () => new ReaggieServerService());
  };

  it('say on the first picture that the thumbnail before it waits for a review', async () => {
    const lines: { onmessage?: (event: { data: string }) => void }[] = [];

    faked['EventSource'] = class {
      onmessage?: (event: { data: string }) => void;
      close = jest.fn();

      constructor() {
        lines.push(this);
      }
    };

    const server = serverWith((_, form) =>
      form.has('thumb') ? of(new HttpResponse({ body: { ok: true, tracking: 'small' } })) : NEVER,
    );
    const settle = () => new Promise(resolve => setTimeout(resolve));
    const hear = async (news: object) => {
      lines[0].onmessage!({ data: JSON.stringify(news) });
      await settle();
    };

    void server.make(newReaggieRoom(), [laid(2, 2)], [puzzle]);
    await settle();
    await hear({ type: 'progress', reviews: [{ queue: 2 }] });
    expect(server.uploads()[0]).toMatchObject({ state: 'waiting', note: expect.stringContaining('2') });

    await hear({ type: 'success' });
    expect(server.uploads()[0]).toMatchObject({ state: 'waiting', note: undefined });
    delete faked['EventSource'];
  });

  it('go to a server that takes 64 files at a time, with one for the list of rooms', async () => {
    let held = 0;
    const post = (url: string, form: FormData) => {
      if (url.endsWith('create-room')) return of({ id: 'made' });

      expect(held + form.getAll('files').length).toBeLessThanOrEqual(64);
      if (!form.has('thumb')) held++;

      return of(new HttpResponse({ body: { ok: true } }));
    };
    const server = serverWith(post);

    expect(
      await server.make(
        newReaggieRoom(),
        Array.from({ length: 64 }, () => laid(2, 2)),
        Array.from({ length: 64 }, () => puzzle),
      ),
    ).toEqual({
      id: 'made',
    });
    expect(held).toBe(64);
  });
});
