import { InjectionToken } from '@angular/core';

export const rereaggieHome = new InjectionToken<string>('rereaggieHome', {
  providedIn: 'root',
  factory: () => '/',
});

export function roomPath(home: string, roomId: string): string {
  return `${home.replace(/\/$/, '')}/${roomId}`;
}
