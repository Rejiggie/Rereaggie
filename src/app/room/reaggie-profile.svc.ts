import { Injectable, inject } from '@angular/core';
import { normalizeColor, normalizeName } from 'rejiggie-client/player/profile.m';
import { ProfileService } from 'rejiggie-client/player/profile.svc';
import { newcomer } from '../accounts.m';
import { reaggieCredentials } from '../credentials';

@Injectable()
export class ReaggieProfileService extends ProfileService {
  private readonly _credentials = inject(reaggieCredentials);

  override load(remembered: boolean) {
    super.load(remembered);

    const { name, color } = this.usual();
    const account = this._credentials.account();

    this.shared.set(account ? { name: name || newcomer.name, color: color || newcomer.color } : newcomer);

    if (!account) return;

    this.name.set(normalizeName(account.name));
    this.color.set(normalizeColor(account.color));
  }

  override set(name: string, color: string, avatar?: string, banner?: string) {
    const account = this._credentials.account();

    if (!account) {
      super.set(name, color, avatar, banner);
      return;
    }

    const own = { name: normalizeName(name), color: normalizeColor(color) };
    const shared = this.shared();

    this.name.set(own.name === shared?.name ? '' : own.name);
    this.color.set(own.color === shared?.color ? '' : own.color);
    this._credentials.keepAccount({ ...account, name: this.name(), color: this.color() });
  }
}
