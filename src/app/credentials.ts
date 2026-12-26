import { InjectionToken, computed, signal } from '@angular/core';
import { storedJson, storedText, storeJson, storeText } from 'rejiggie-client/stored/stored';
import { ReaggieAccount, accountsOf, withAccount } from './accounts.m';

const secretsKey = 'rejiggie-reaggie-secrets';
const tokenKey = 'rejiggie-reaggie-token';
const bingoKey = 'rejiggie-reaggie-bingo-token';
const bingoToldKey = 'rejiggie-reaggie-bingo-told';
const bingoEmptyKey = 'rejiggie-reaggie-bingo-empty';
const accountsKey = 'rejiggie-reaggie-accounts';
const followKey = 'rejiggie-reaggie-follow';
const recordKey = 'rejiggie-reaggie-record';
const reportedKey = 'rejiggie-reaggie-reported';

const reportedAtMost = 200;

export class ReaggieCredentials {
  private readonly _bingoToken = signal(read(bingoKey));

  private readonly _token = signal(read(tokenKey));
  private readonly _kept = signal(accountsOf(read(accountsKey)));

  readonly accounts = computed(() => {
    const token = this._token();
    const kept = this._kept();

    return !token || kept.some(account => account.token === token)
      ? kept
      : withAccount(kept, { token, name: '', color: '' });
  });

  readonly account = computed(() => this.accounts().find(({ token }) => token === this._token()));

  readonly changedElsewhere = signal(0);

  private readonly _reported = signal(reportedRooms());

  constructor() {
    globalThis.addEventListener?.('storage', ({ key }) => {
      if (key === accountsKey || key === null) this._kept.set(accountsOf(read(accountsKey)));

      if (key === bingoKey || key === null) this._bingoToken.set(read(bingoKey));

      if (key !== null && ![tokenKey, recordKey].includes(key)) return;

      this._token.set(read(tokenKey));
      this.changedElsewhere.update(count => count + 1);
    });
  }

  keepAccount(account: ReaggieAccount) {
    this.store(withAccount(this.accounts(), account));
  }

  dropAccount(token: string) {
    this.store(this.accounts().filter(account => account.token !== token));

    if (token === this.token) this.token = '';
  }

  private store(accounts: ReaggieAccount[]) {
    storeJson(accountsKey, accounts);
    this._kept.set(accounts);
  }

  tellOtherTabsRecordChanged() {
    storeText(recordKey, `${Date.now()}`);
  }

  get freelyFollowed(): number {
    return Number(read(followKey)) || 0;
  }

  set freelyFollowed(events: number) {
    storeText(followKey, events ? `${events}` : '');
  }

  hasReported(roomId: string): boolean {
    return this._reported().includes(roomId);
  }

  markReported(roomId: string) {
    const rooms = [...reportedRooms().filter(id => id !== roomId), roomId].slice(-reportedAtMost);

    storeJson(reportedKey, rooms);
    this._reported.set(rooms);
  }

  roomsNewestFirst(): string[] {
    return Object.keys(this.secrets()).reverse();
  }

  forgetRoom(roomId: string) {
    const others = Object.fromEntries(Object.entries(this.secrets()).filter(([id]) => id !== roomId));

    storeJson(secretsKey, others);
  }

  secretOf(roomId: string): string {
    return this.secrets()[roomId] ?? '';
  }

  keep(roomId: string, secret: string) {
    storeJson(secretsKey, { ...this.secrets(), [roomId]: secret });
  }

  get token(): string {
    return this._token();
  }

  set token(token: string) {
    storeText(tokenKey, token);
    this._token.set(token);
  }

  get bingoToken(): string {
    return this._bingoToken();
  }

  set bingoToken(token: string) {
    storeText(bingoKey, token);
    this._bingoToken.set(token);
  }

  get emptyCardAt(): number {
    return Number(read(bingoEmptyKey));
  }

  set emptyCardAt(ms: number) {
    storeText(bingoEmptyKey, `${ms}`);
  }

  newLines(token: string, lines: readonly string[]): string[] {
    const [of, ...before] = read(bingoToldKey).split(' ');
    const told = of === encodeURIComponent(token) ? before : [];

    storeText(bingoToldKey, [encodeURIComponent(token), ...lines].join(' '));

    return lines.filter(line => !told.includes(line));
  }

  private secrets(): Record<string, string> {
    const stored = storedJson(secretsKey);

    return stored && typeof stored === 'object' ? (stored as Record<string, string>) : {};
  }
}

export const reaggieCredentials = new InjectionToken<ReaggieCredentials>('reaggieCredentials', {
  providedIn: 'root',
  factory: () => new ReaggieCredentials(),
});

const read = (key: string) => storedText(key) ?? '';

function reportedRooms(): string[] {
  const rooms = storedJson(reportedKey);

  return Array.isArray(rooms) ? rooms.map(String) : [];
}
