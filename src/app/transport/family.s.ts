import { HubEvents, IHubService, RoomSnapshot } from 'rejiggie-client/shapes/hub.s';
import { RoomSettings } from 'rejiggie-client/shapes/room.s';
import { ReaggieRoom } from './frames.s';
import type { ReaggieProblem, ReaggieReplica } from './replica.m';

export type ReaggieEvents = HubEvents;

type NotAsked =
  'name' | 'clientId' | 'handId' | 'carry' | 'startConnection' | 'stopConnection' | keyof ReaggieEvents;

export type ReaggieSends = Omit<IHubService, NotAsked>;

export type ReaggieText = Record<string, unknown>;

export interface ReaggieJoin {
  name: string;
  color: string;
  secret: string;
  token: string;
  bingoToken: string;

  ts: number;
}

export interface ReaggieDesk {
  readonly me: number;

  readonly ready: boolean;

  readonly lastHeard: number;

  /** The last time the room said nothing for longer than it ever does on a good line. */
  readonly lastSilence: { from: number; to: number };

  readonly roomId: string;

  readonly replica: ReaggieReplica;

  send(message: ReaggieText | ArrayBuffer): void;

  say(command: string): void;

  tell<K extends keyof ReaggieEvents>(event: K, ...told: Parameters<ReaggieEvents[K]>): void;

  nextSequence(): number;

  tellRules(): void;

  tellState(): void;

  adopt(room: ReaggieRoom): void;

  cover(problem: ReaggieProblem): void;

  rejoin(): void;
}

export interface ReaggieFamily {
  texts?: Record<string, (message: ReaggieText) => void>;

  opcodes?: Record<number, (view: DataView) => void>;

  sends?: Partial<ReaggieSends>;

  /** Before the room changes: what this player moved since the last message is taken in. */
  settle?(): void;

  /** While the line is still open: what waits is sent now. */
  leaving?(): void;

  joining?(): Partial<ReaggieJoin>;

  entering?(roomId: string): void;

  left?(): void;

  adopt?(room: ReaggieRoom): void;

  /** `isForAll`: the server sent it to everybody, as it does after going back to an earlier board. */
  resynced?(room: ReaggieRoom, again: boolean, isForAll?: boolean): void;

  state?(isDelta: boolean): Partial<RoomSnapshot>;

  stated?(): void;

  settings?(): Partial<RoomSettings>;

  closed?(code: number, reason: string): boolean;
}

export type MakeReaggieFamily = (desk: ReaggieDesk) => ReaggieFamily;
