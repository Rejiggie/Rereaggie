import { DOCUMENT, Injectable, inject } from '@angular/core';
import { reaggieAddress, reaggieLive } from '../origin';

@Injectable({ providedIn: 'root' })
export class PushLineService {
  private readonly _workers = inject(DOCUMENT, { optional: true })?.defaultView?.navigator?.serviceWorker;
  private readonly _isTheirSite = inject(reaggieAddress).isTheirSite;

  readonly isPossible = inject(reaggieLive) && !!this._workers && 'PushManager' in globalThis;

  async open(): Promise<PushManager | undefined> {
    if (!this.isPossible || this._isTheirSite) return this.manager();

    await this._workers?.register(`follow-worker.js?${new URLSearchParams(noticeTexts())}`);

    return (await this._workers?.ready)?.pushManager;
  }

  async subscription(): Promise<PushSubscriptionJSON | undefined> {
    return (await (await this.manager())?.getSubscription())?.toJSON();
  }

  private async manager(): Promise<PushManager | undefined> {
    if (!this.isPossible) return undefined;

    return (await this._workers?.getRegistration(this._isTheirSite ? '/' : undefined))?.pushManager;
  }
}

function noticeTexts(): Record<string, string> {
  const name = '{name}';

  return {
    create: $localize`:@@jiggieFollow.made:${name}:name: made a room on jiggie.fun`,
    joined: $localize`:@@jiggieFollow.joined:${name}:name: joined a room on jiggie.fun`,
  };
}
