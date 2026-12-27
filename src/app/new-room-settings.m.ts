import { shareTotal, totalOf } from 'rejiggie-client/puzzle-picker/staged.m';
import { readLayout, readScript, readScripted } from 'rejiggie-client/scripts/read.m';
import { readCutOf } from 'rejiggie-client/services/room-content.m';
import { recordOf } from 'rejiggie-client/stored/json.m';
import {
  FlippingRules,
  NewReaggieRoom,
  StagedReaggie,
  pieceLimits,
  roomChoices,
  secondsOf,
  tagLengthLimit,
  tagLimit,
} from './making.m';

export function settingsOf(room: NewReaggieRoom, staged: readonly StagedReaggie[]): Record<string, unknown> {
  const { choices, cut, flips, heldBack, layout, scripted, centers, tags } = room;

  return {
    choices,
    cut,
    flips,
    heldBack,
    layout,
    scripted: readScripted(scripted),
    centers: readScript(centers),
    tags,
    pieces: totalOf(staged),
  };
}

export function withSettings(room: NewReaggieRoom, content: Record<string, unknown>): NewReaggieRoom {
  const { choices, cut, flips, heldBack, layout, scripted, centers, tags, voronoi } = content;
  const chosen = recordOf(choices);
  const laid = readScripted(scripted);
  const lies = readLayout(layout);
  const placed = readScript(centers);

  return {
    ...room,
    ...(choices === undefined
      ? {}
      : { choices: Object.fromEntries(roomChoices.map(choice => [choice, chosen[choice] === true])) }),
    ...(voronoi === true ? { choices: { ...room.choices, voronoi } } : {}),
    cut: readCutOf(cut) ?? room.cut,
    flips: { ...room.flips, ...readFlips(flips) },
    ...(typeof heldBack === 'number' && heldBack >= 0 ? { heldBack: Math.floor(heldBack) } : {}),
    ...(laid || lies ? { scripted: laid, layout: laid ? undefined : lies } : {}),
    ...(placed || choices !== undefined ? { centers: placed } : {}),
    ...(Array.isArray(tags)
      ? {
          tags: tags
            .filter(tag => typeof tag === 'string')
            .map(tag => tag.slice(0, tagLengthLimit))
            .slice(0, tagLimit),
        }
      : {}),
  };
}

export function withPieces(
  staged: readonly StagedReaggie[],
  { pieces }: Record<string, unknown>,
): StagedReaggie[] {
  const plain = staged.map((puzzle): StagedReaggie => {
    const own = { ...puzzle };

    for (const choice of ['flips', 'layout', 'scripted', 'centers', 'kept'] as const) delete own[choice];

    return own;
  });

  return typeof pieces === 'number' && pieces > 0
    ? shareTotal(plain, Math.min(pieceLimits.most, Math.max(pieces, pieceLimits.fewest, staged.length * 2)))
    : plain;
}

function readFlips(raw: unknown): Partial<FlippingRules> {
  const { linked, start, self, every, fit, fitted } = recordOf(raw);
  const seconds = Array.isArray(every) ? secondsOf(every.join(',')) : undefined;

  return {
    ...(typeof linked === 'boolean' ? { linked } : {}),
    ...(isOneOf(start, ['random', 'front', 'back'] as const) ? { start } : {}),
    ...(isOneOf(self, ['off', 'on', 'only'] as const) ? { self } : {}),
    ...(seconds ? { every: seconds } : {}),
    ...(isOneOf(fit, ['pad', 'crop', 'stretch'] as const) ? { fit } : {}),
    ...(isOneOf(fitted, ['back', 'front'] as const) ? { fitted } : {}),
  };
}

function isOneOf<T>(value: unknown, known: readonly T[]): value is T {
  return known.includes(value as T);
}
