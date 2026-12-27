import { recordOf } from 'rejiggie-client/stored/json.m';
import { ReaggieGroup, ReaggiePlacement, ReaggieSet } from '../transport/frames.s';
import { nameLimit, pieceLimits } from '../making.m';
import { countIn } from './solo.m';
import { notesOf } from '../room/board-things.m';
import { SoloBag, SoloRoom } from './solo.s';

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isSize = (value: unknown): value is number => isNumber(value) && value > 0;
const isCount = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0;
const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const numbersOf = (value: unknown): number[] => listOf(value).filter(isNumber);

export function soloRoomFrom(
  raw: unknown,
  { id, madeAt, pictures }: Pick<SoloRoom, 'id' | 'madeAt' | 'pictures'>,
): SoloRoom | undefined {
  const { facts: told, bags, heldBack, neighbors, pictures: named, notes } = recordOf(raw);
  const facts = recordOf(told);
  const names = new Map(listOf(named).map((name, at) => [name, pictures[at]]));
  const sets = listOf(facts['sets']).map(set => setFrom(recordOf(set), names));
  const groups = listOf(facts['groups']).map(group => groupFrom(recordOf(group)));

  if (!sets.length || !sets.every(isSet) || !isSize(facts['boardWidth']) || !isSize(facts['boardHeight']))
    return undefined;

  return isWhole(groups, sets)
    ? {
        id,
        madeAt,
        pictures,
        bags: listOf(bags).map((bag): SoloBag => {
          const { until, places } = recordOf(bag);

          return { until: numbersOf(until), places: placesFrom(places) };
        }),
        heldBack: placesFrom(heldBack),
        notes: notesOf({ notes }),
        ...(Array.isArray(neighbors) ? { neighbors: neighbors.map(numbersOf) } : {}),
        facts: {
          ...facts,
          name: String(facts['name'] ?? '').slice(0, nameLimit),
          sets,
          groups,
        } as SoloRoom['facts'],
      }
    : undefined;
}

const isSet = (set: ReaggieSet | undefined): set is ReaggieSet => !!set;

function setFrom(raw: Record<string, unknown>, names: ReadonlyMap<unknown, string>): ReaggieSet | undefined {
  const set = raw as unknown as ReaggieSet;
  const image = names.get(set.image);
  const image2 = names.get(set.image2);
  const hasCells = Array.isArray(set.sites) && set.sites.every(site => numbersOf(site).length === 2);

  if (
    !image ||
    (set.image2 && !image2) ||
    ![set.width, set.height, set.imageWidth, set.imageHeight].every(isSize) ||
    !(hasCells || (!set.sites && isCount(set.cols) && isCount(set.rows)))
  )
    return undefined;

  const times = numbersOf(set.autoflip?.times).filter(time => time >= 1);

  return {
    ...set,
    image,
    ...(image2 ? { image2 } : {}),
    autoflip: times.length ? { times, manual: !!set.autoflip?.manual } : undefined,
  };
}

function groupFrom(raw: Record<string, unknown>): ReaggieGroup {
  const { id, set, x, y, rot, f, locked, rotp } = raw;

  return {
    id: Number(id),
    set: Number(set),
    x: Number(x),
    y: Number(y),
    rot: isNumber(rot) ? rot & 3 : 0,
    f: !!f,
    locked: !!locked,
    ids: numbersOf(raw['ids']),
    indices: numbersOf(raw['indices']),
    ...(isNumber(rotp) ? { rotp } : {}),
  };
}

function placesFrom(raw: unknown): ReaggiePlacement[] {
  return listOf(raw)
    .map(place => recordOf(place) as unknown as ReaggiePlacement)
    .filter(({ id, x, y }) => [id, x, y].every(isNumber))
    .map(({ id, x, y }) => ({ id, x, y }));
}

function isWhole(groups: readonly ReaggieGroup[], sets: readonly ReaggieSet[]): boolean {
  const counts = sets.map(countIn);
  const total = counts.reduce((sum, count) => sum + count, 0);
  const pieces = new Set<string>();
  const ids = new Set<number>();
  let named = 0;

  if (total > pieceLimits.most) return false;

  for (const { id, ids: others, indices, set, x, y } of groups) {
    if (!isNumber(x) || !isNumber(y)) return false;

    for (const index of indices)
      if (index >= 0 && index < counts[set] && Number.isInteger(index)) pieces.add(`${set}-${index}`);

    for (const own of [id, ...others]) if (own >= 0 && own <= pieceLimits.most) ids.add(own);

    named += indices.length;
  }

  return pieces.size === total && named === total && ids.size === total;
}
