import '@angular/compiler';
import { HttpClient } from '@angular/common/http';
import { Injector, runInInjectionContext } from '@angular/core';
import { ArtService } from 'rejiggie-client/art/art.svc';
import { Observable, of, throwError } from 'rxjs';
import { theirLore } from '../../app/comics/their-lore';
import { reaggieAddress } from '../../app/origin';
import { ReaggieServerService } from '../../app/server.svc';

const sourceWith = async (comics: Observable<unknown>) => {
  const art = {
    load: () => Promise.resolve(),
    url: (_: string, name: string) => (name === '01.webp' ? 'ours/01' : ''),
  };
  const injector = Injector.create({
    providers: [
      { provide: ArtService, useValue: art },
      { provide: HttpClient, useValue: { get: () => of({ intro: 'Once', comics: {} }) } },
      { provide: reaggieAddress, useValue: { api: (path: string) => `theirs/${path}` } },
      { provide: ReaggieServerService, useValue: { comics: () => comics } },
    ],
  });
  const source = runInInjectionContext(injector, theirLore);

  await Promise.resolve();

  return source;
};

describe("the lore page's comics from their server", () => {
  const told = [{ filepath: '/new.webp', description: 'New' }, { filepath: '/1.png.webp' }];

  it('are those it tells, with our intro, and our small copy of one we know', async () => {
    const source = await sourceWith(of(told));

    expect(source.ready()).toBe(true);
    expect(source.count()).toBe(2);
    expect(source.intro()).toBe('Once');
    expect(source.isHtml).toBe(true);
    expect(source.description(1)).toBe('New');
    expect(source.picture(0)).toBe('theirs/assets/comics/1.png.webp');
    expect(source.picture(0, 362)).toBe('ours/01');
    expect(source.picture(1, 362)).toBe('theirs/assets/comics/new.webp');
  });

  it('are none where it has none', async () => {
    const source = await sourceWith(of([]));

    expect(source.ready()).toBe(true);
    expect(source.count()).toBe(0);
    expect(source.unanswered()).toBe(false);
  });

  it('are unanswered where it does not answer', async () => {
    const source = await sourceWith(throwError(() => new Error('gone')));

    expect(source.ready()).toBe(false);
    expect(source.unanswered()).toBe(true);
  });
});
