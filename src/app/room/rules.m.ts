import { LeftOut } from 'rejiggie-client/room-panels/room-limits';
import { Rule } from 'rejiggie-client/room-rules/room-rules.m';
import { noRules, RoomSettings } from 'rejiggie-client/shapes/room.s';
import type { ReaggieRoomFacts } from './room-store';

export interface ReaggieFlags {
  hidePreview?: boolean;
  nolockunlock?: boolean;
  nomultiselect?: boolean;
  norectselect?: boolean;
  nostack?: boolean;
  votekick?: boolean;
  jigchan?: boolean;
}

export const oppositeRules: readonly Rule[] = ['stacking', 'votekick'];

const flagNames = [
  'hidePreview',
  'nolockunlock',
  'nomultiselect',
  'norectselect',
  'nostack',
  'votekick',
  'jigchan',
] as const satisfies readonly (keyof ReaggieFlags)[];

export function flagsOf(raw: Partial<Record<string, unknown>>, held: ReaggieFlags = {}): ReaggieFlags {
  const flags: ReaggieFlags = { ...held };

  for (const name of flagNames) if (name in raw) flags[name] = !!raw[name];

  return flags;
}

/** `isFree`: this player may change the rules, so those on locking and selecting don't hold for them. */
export function rulesOf(flags: ReaggieFlags, room?: ReaggieRoomFacts, isFree = false): RoomSettings {
  return {
    ...noRules,
    pre: !!flags.hidePreview,
    lock: !isFree && !!flags.nolockunlock,
    select: !isFree && !!flags.nomultiselect,
    box: !isFree && !!flags.norectselect,
    stacking: !flags.nostack,
    votekick: !flags.votekick,
    jigchan: !(flags.jigchan && room?.juke) || !!room.sets.some(set => set.sites),
    rotation: !!room?.rotation,
    flipping: !!room?.flipping,
    cut: room?.sets.some(set => set.sites) ? 'voronoi' : 'grid',
  };
}

export function leftOutOf(room: ReaggieRoomFacts | undefined, solo = false): readonly LeftOut[] {
  return [
    ...(room?.endTime ? (['restore'] as const) : []),
    ...(solo ? (['settings', 'report'] as const) : []),
  ];
}

export function flagsFrom(rules: RoomSettings): ReaggieFlags {
  return {
    hidePreview: rules.pre,
    nolockunlock: rules.lock,
    nomultiselect: rules.select,
    norectselect: rules.box ?? rules.select,
    nostack: !rules.stacking,
    votekick: !rules.votekick,
    jigchan: !rules.jigchan,
  };
}

export function flagsAfter(held: ReaggieFlags, shown: RoomSettings, wanted: RoomSettings): ReaggieFlags {
  const [before, after] = [flagsFrom(shown), flagsFrom(wanted)];
  const changed = flagNames.filter(name => before[name] !== after[name]);

  return { ...held, ...Object.fromEntries(changed.map(name => [name, after[name]])) };
}

export function optionsOf(flags: ReaggieFlags, name?: string): Record<string, unknown> {
  const all = Object.fromEntries(flagNames.map(flag => [flag, !!flags[flag]]));

  return { type: 'options', ...all, ...(name === undefined ? {} : { name }) };
}
