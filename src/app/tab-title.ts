import { DestroyRef, effect, inject } from '@angular/core';

export function showTabTitle(room: () => string | undefined = () => undefined) {
  const before = document.title;

  effect(() => {
    const name = room();

    document.title = name ? `${name} · Re:reaggie` : 'Re:reaggie';
  });

  inject(DestroyRef).onDestroy(() => (document.title = before));
}
