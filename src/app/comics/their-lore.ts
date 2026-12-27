import { computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { catchError, map, of } from 'rxjs';
import { LoreSource, ownLore } from 'rejiggie-client/pages/lore/lore-source';
import { reaggieAddress } from '../origin';
import { ReaggieServerService } from '../server.svc';
import { comicsFrom } from './comics.m';

export function theirLore(): LoreSource {
  const ours = ownLore();
  const address = inject(reaggieAddress);
  const told = toSignal(
    inject(ReaggieServerService)
      .comics()
      .pipe(
        map(answer => comicsFrom(answer, path => address.api(path) ?? '')),
        catchError(() => of(null)),
      ),
  );
  const comics = computed(() => told() ?? []);

  return {
    count: computed(() => comics().length),
    ready: computed(() => ours.ready() && !!told()),
    unanswered: computed(() => told() === null),
    intro: ours.intro,
    isHtml: true,
    description: page => comics()[page]?.description ?? '',
    picture: (page, width) => {
      const { picture, ownPage } = comics()[page];
      const small = width && ownPage !== undefined ? ours.picture(ownPage, width) : '';

      return small || picture;
    },
  };
}
