import { InjectionToken, computed, signal } from '@angular/core';
import { Subject } from 'rxjs';
import { RunningText } from './board-effects/effects.m';
import { PollKitten, PollZone } from './board-things.m';
import { ReaggiePlaylist } from './playlist.m';
import { keepTicket, keptTicket } from './jiggie-scratch/kept-ticket';
import { Ticket } from './jiggie-scratch/ticket.m';
import { ReaggieRight, isHost, rightsOf } from '../rights.m';
import { Awards } from './solved/solved.m';
import { ReaggieRoom, ReaggieUser } from '../transport/frames.s';

export interface ReaggieRoomFacts extends ReaggieRoom {
  key?: string | null;
  nsfw?: boolean;
  tags?: string[];
  startTime?: number;
  endTime?: number;
  juke?: boolean;
  scores?: boolean;
}

export interface FollowRequest {
  id: string;
  from: number;
  events: number;
}

export class ReaggieRoomStore {
  readonly roomId = signal('');

  readonly room = signal<ReaggieRoomFacts | undefined>(undefined);
  readonly users = signal<readonly ReaggieUser[]>([]);

  readonly me = signal(-1);

  readonly playlist = signal<ReaggiePlaylist>({});
  readonly poll = signal<{ question: string; zones: readonly PollZone[] }>({ question: '', zones: [] });
  readonly pollDraft = signal<readonly PollZone[]>([]);
  readonly kittens = signal<readonly PollKitten[]>([]);

  readonly awards = signal<Awards>({});

  readonly ticket = signal<Ticket | undefined>(undefined);

  readonly followRequests = signal<readonly FollowRequest[]>([]);

  readonly runningTexts = new Subject<RunningText>();

  readonly remarks = new Subject<string>();

  readonly quietCommands = new Subject<string>();

  readonly settingsOpen = signal(false);
  readonly pollOpen = signal(false);
  readonly reportAsked = new Subject<void>();

  readonly followed = signal(-1);
  readonly followAsked = new Subject<void>();

  readonly muted = signal(-1);
  readonly muteAsked = new Subject<void>();

  readonly goBackAsked = new Subject<number>();

  readonly rights = computed<ReadonlySet<ReaggieRight>>(() =>
    rightsOf(this.users().find(user => user.id === this.me())?.isHost),
  );
  readonly isHost = computed(() => isHost(this.rights()));

  readonly followable = computed(() =>
    this.users().filter(({ id, hasToken }) => hasToken && id !== this.me()),
  );

  titleOf(roomId: string): string | undefined {
    const room = this.room();

    return room && this.roomId() === roomId ? room.name || roomId : undefined;
  }

  enter(roomId: string) {
    if (roomId !== this.roomId()) this.ticket.set(keptTicket(roomId));

    this.roomId.set(roomId);
    this.settingsOpen.set(false);
    this.pollOpen.set(false);
    this.room.set(undefined);
    this.users.set([]);
    this.me.set(-1);
    this.playlist.set({});
    this.clearTable();
    this.awards.set({});
    this.followRequests.set([]);
  }

  keepTicket(ticket: Ticket | undefined) {
    this.ticket.set(ticket);
    keepTicket(this.roomId(), ticket);
  }

  clearTable() {
    this.poll.set({ question: '', zones: [] });
    this.kittens.set([]);
  }
}

export const reaggieRoom = new InjectionToken<ReaggieRoomStore>('reaggieRoom', {
  providedIn: 'root',
  factory: () => new ReaggieRoomStore(),
});
