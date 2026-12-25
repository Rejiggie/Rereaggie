import { DOCUMENT, InjectionToken, inject } from '@angular/core';
import { ReaggieAddress } from './address.m';

export const reaggieOrigin = new InjectionToken<string>('reaggieOrigin', {
  providedIn: 'root',
  factory: () => globalThis.location?.origin ?? '',
});

export const reaggieAddress = new InjectionToken<ReaggieAddress>('reaggieAddress', {
  providedIn: 'root',
  factory: () => new ReaggieAddress(inject(reaggieOrigin), globalThis.location?.host),
});

export const reaggieLive = new InjectionToken<boolean>('reaggieLive', {
  providedIn: 'root',
  factory: () => !!inject(DOCUMENT, { optional: true })?.querySelector?.('meta[name="reaggie-live"]'),
});
