import { jsonOf } from 'rejiggie-client/stored/json.m';
import { ReaggieRight } from './rights.m';

export interface ReaggieAccount {
  token: string;
  name: string;
  color: string;
}

export const newcomer = { name: 'Anonymous', color: '#ff5bb6' };

export interface ReaggieRecord {
  name: string;
  mutelist: { id: string; name: string; date: number; spec?: MuteRange }[];
  trustees: { id: string; name: string; date: number; perms: ReaggieRight[] }[];
  followers: { id: string; name: string; date: number; permissions: number }[];
}

export type MuteRange = 'exact' | 'narrow' | 'large';

export type RecordList = 'mutelist' | 'trustees' | 'followers';

export const followEvents = ['newPublic', 'newPrivate', 'joinPublic', 'joinPrivate'] as const;

export type FollowEvent = (typeof followEvents)[number];

export function accountsOf(json: string): ReaggieAccount[] {
  const stored = jsonOf(json);

  if (!Array.isArray(stored)) return [];

  return stored
    .map((one: Partial<ReaggieAccount> | null) => ({
      token: textOf(one?.token),
      name: textOf(one?.name),
      color: textOf(one?.color),
    }))
    .filter(({ token }) => token);
}

export function exportedAccounts(text: string): ReaggieAccount[] {
  const exported = jsonOf(text);

  if (!Array.isArray(exported)) return [];

  return exported
    .map((one: { val?: unknown; username?: unknown; color?: unknown } | null) => ({
      token: textOf(one?.val),
      name: textOf(one?.username),
      color: textOf(one?.color),
    }))
    .filter(({ token }) => token);
}

export function exportOf(accounts: readonly ReaggieAccount[]): string {
  return JSON.stringify(
    accounts.map(({ token, name, color }) => ({ name, val: token, username: name, color })),
    null,
    2,
  );
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export function withAccount(accounts: readonly ReaggieAccount[], account: ReaggieAccount): ReaggieAccount[] {
  return accounts.some(({ token }) => token === account.token)
    ? accounts.map(one => (one.token === account.token ? account : one))
    : [...accounts, account];
}

export function newCodeOf(random: Uint8Array): string {
  return Array.from(random, byte => (byte % 32).toString(32)).join('');
}

export function eventsOf(bits: number): FollowEvent[] {
  return followEvents.filter((_, at) => bits & (1 << at));
}

export function withEvent(bits: number, event: FollowEvent, on: boolean): number {
  const bit = 1 << followEvents.indexOf(event);

  return on ? bits | bit : bits & ~bit;
}

export function followsUnasked(asked: number, allowed: number): boolean {
  return (asked & allowed) === asked;
}
