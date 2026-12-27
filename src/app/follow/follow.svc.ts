import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { FollowedPlayer, ReaggieServerService } from '../server.svc';
import { PushLineService } from './push-line.svc';

@Injectable({ providedIn: 'root' })
export class FollowService {
  private readonly _server = inject(ReaggieServerService);
  private readonly _line = inject(PushLineService);

  readonly isPossible = this._line.isPossible;

  async subscribe(): Promise<PushSubscriptionJSON | undefined> {
    const manager = await this._line.open();
    const held = await manager?.getSubscription();

    if (!manager || held) return held?.toJSON();

    const { vapid } = await firstValueFrom(this._server.pushKey());

    return (await manager.subscribe({ applicationServerKey: vapid, userVisibleOnly: true })).toJSON();
  }

  async followed(): Promise<FollowedPlayer[]> {
    const endpoint = (await this._line.subscription())?.endpoint;

    return endpoint ? ((await firstValueFrom(this._server.followed(endpoint))).following ?? []) : [];
  }

  async stop(place: number): Promise<void> {
    const endpoint = (await this._line.subscription())?.endpoint;

    if (endpoint) await firstValueFrom(this._server.unfollow(endpoint, place));
  }
}
