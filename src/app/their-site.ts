import { InjectionToken, inject } from '@angular/core';
import { reaggieOrigin } from './origin';

export const theirSite = 'https://jiggie.fun';

export function isJiggieFun(origin: string, named?: string): boolean {
  return [origin, named].includes(theirSite);
}

export const isTheirSite = new InjectionToken<boolean>('isTheirSite', {
  providedIn: 'root',
  // The program shows the page at an address of its own, and names the site in it.
  factory: () =>
    isJiggieFun(
      inject(reaggieOrigin),
      document.querySelector<HTMLMetaElement>('meta[name="reaggie-site"]')?.content,
    ),
});
