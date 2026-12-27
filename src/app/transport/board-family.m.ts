import { PiecePlacement } from 'rejiggie-client/shapes/hub.s';
import { Point } from 'rejiggie-client/shapes/plane.s';
import {
  NamingOpcode,
  Opcode,
  PlacingOpcode,
  encodeFlips,
  encodeGroupIds,
  encodeMerge,
  encodePlacements,
  encodeTurns,
  readFlips,
  readGroupIds,
  readMerge,
  readPlacements,
  readRots,
  readTurns,
  senderOf,
} from './codec.m';
import { Allowance } from './allowance.m';
import { keptOnBoard, lackingFor } from './edge.m';
import { MakeReaggieFamily } from './family.s';
import { ReaggieGroup, ReaggiePlacement, ReaggieRoom, ReaggieSet, ReaggieTurn } from './frames.s';
import { OwnMoves, TakenBack, heardEveryMs, isNear, liesAs } from './own-moves.m';
import { GroupSpot, isHidden, playerIdOf } from './replica.m';
import { rightsOf } from '../rights.m';

/** How long after a message about moves the next one goes. Their server passes on the newest place of every 20 ms: two in that time keep it fresh and even. */
const moveEveryMs = { few: 12, many: 40, most: 50 };

const mostFew = 100;

const mostMany = 500;

const paceOf = (groups: number) =>
  groups <= mostFew ? moveEveryMs.few : groups <= mostMany ? moveEveryMs.many : moveEveryMs.most;

const serverUser = 0xffff;
const nobody = 'server';

const mostHeld = 2;

/** How long their page takes to glide a group to where a move puts it; a drop cuts that short. */
const landingMs = 400;

const mostGliding = 500;

/** For this long after a move of one's own, another's drop of the same group can be older than that move. */
const crossedMs = 10_000;

/** Within this time after the return their server takes back what the lost connection had moved. */
const settledMs = 10_000;

const relaidMs = 2000;

/** What waited on a slow line comes in all at once. */
const unsureMs = 1000;

/** Without an answer for this long, a question was taken for a drop. */
const unansweredMs = 5000;

const joinsPerSecond = 8;

const picksPerSecond = 8;

/** Their server throws out whoever sends a text above 256 KB. */
const placesAtOnce = 3000;

/** So many are named in one message and laid down in one go: of more, no page answers its player meanwhile. */
const mostAtOnce = 10_000;

interface Carried {
  groups: { group: ReaggieGroup; dx: number; dy: number }[];
  /** What touched them when they were picked up, in somebody else's hands: the table can count it to the lump. */
  beside: readonly { set: number; index: number }[];
}

export const boardFamily: MakeReaggieFamily = desk => {
  const { replica } = desk;

  const carried = new Map<string, Carried>();

  const unsent = new Set<ReaggieGroup>();
  /** Where the pieces that lead what is carried came to lie since the last message. */
  const waiting = new Map<string, PiecePlacement>();
  /** Where the table let go of a group that lies elsewhere because of the edge: there it touches what it joins. */
  const letGoOver = new WeakMap<ReaggieGroup, { from: Point; lies: Point }>();
  const locksAsked = new WeakSet<ReaggieGroup>();

  const flipsAsked = new Map<ReaggieGroup, number>();

  const tied = new Set<number>();

  const followed = new Set<number>();

  const selected = new Map<ReaggieGroup, number>();

  /** The groups this player has let go of, still in hand for the room until they have glided home on every page. */
  const landing = new Map<ReaggieGroup, ReturnType<typeof setTimeout>>();
  /** What somebody else turned in this player's hand: the table shows no turn there. */
  const turnedInHand = new Set<ReaggieGroup>();

  const ownMoves = new OwnMoves();

  let toLayAgain: TakenBack[] = [];
  /** Where the room had what was laid again on return: there the table then lays what was in the hand meanwhile. */
  const relaid = new Map<ReaggieGroup, { lies: GroupSpot; at: number }>();
  let lostTimer: ReturnType<typeof setTimeout> | undefined;

  /** Asked about already, and moved by older news of others since. */
  const unsure = new Set<ReaggieGroup>();
  const beside = new Map<ReaggieGroup, readonly ReaggieGroup[]>();
  const questions = new Map<ReaggieGroup, number>();
  /** How many answers are still to come: one more refuses what this player sent. */
  const awaited = new Map<ReaggieGroup, number>();
  const answers = new Set<ReaggieGroup>();
  /** Selected by somebody else before this player's drop came in: their server may count it as still carried. */
  const mayHang = new Set<ReaggieGroup>();
  const steals = new Set<number>();
  let unansweredTimer: ReturnType<typeof setTimeout> | undefined;
  let unsureTimer: ReturnType<typeof setTimeout> | undefined;
  let silentUntil = 0;

  const formerly = new Set<number>();

  let present = new Set<number>();

  let sentAt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  let toLay: PiecePlacement[] = [];
  /** Lies elsewhere for the room than on this table until its turn has come, and joins nothing there. */
  const notLaid = new Set<ReaggieGroup>();
  let layTimer: ReturnType<typeof setTimeout> | undefined;

  const unjoined = new Map<string, { set: number; index: number }>();

  const joinsAllowed = new Allowance(joinsPerSecond, joinsPerSecond);
  const picksAllowed = new Allowance(picksPerSecond, picksPerSecond);
  let joinTimer: ReturnType<typeof setTimeout> | undefined;
  let mayChangeRoom = false;
  let mayResize = false;

  const holderOf = (group: ReaggieGroup): number | undefined =>
    typeof group.dragged === 'number'
      ? group.dragged
      : typeof group.selected === 'number'
        ? group.selected
        : undefined;
  const isMine = (group: ReaggieGroup) => group.dragged === desk.me;
  const isOthers = (group: ReaggieGroup) => (holderOf(group) ?? desk.me) !== desk.me;
  const isFree = (group: ReaggieGroup) => !group.locked && !isOthers(group) && !isHidden(group);
  const leadOf = (group: ReaggieGroup) => replica.pieceIdsOf(group).slice(0, 1);
  const piecesIn = (groups: readonly ReaggieGroup[]) => groups.flatMap(group => replica.pieceIdsOf(group));
  const placed = (groups: readonly ReaggieGroup[]) => groups.flatMap(group => replica.placementsOf(group));

  const leadsIn = (groups: readonly ReaggieGroup[]) =>
    groups.flatMap(group => replica.placementsOf(group, 1));

  const moveTo = (placements: PiecePlacement[]) => {
    if (placements.length) desk.tell('onMoves', placements);
  };

  const dropped = (placements: PiecePlacement[], senderId: string, joins = 0) => {
    const left = leftBehind(placements);
    const told = left.length ? [...placements, ...placed(left)] : placements;

    if (told.length) desk.tell('onDrops', told, senderId, desk.nextSequence(), joins);
    if (left.length) hold([...left, ...carriedOff(left)]);
  };

  /** What somebody else still carries away from these: with them, the table takes it out of that hand. */
  const carriedOff = (left: readonly ReaggieGroup[]) => {
    const lying = new Set(left);

    return [...beside].flatMap(([group, others]) =>
      typeof group.dragged === 'number' && !isMine(group) && others.some(other => lying.has(other))
        ? [group]
        : [],
    );
  };

  /** The table lets what lies against a piece go along with it, also where the server leaves it lying. */
  const noteBeside = (groups: readonly ReaggieGroup[]) => {
    const named = new Set(groups);
    const seen = new Set<ReaggieGroup>();

    for (const group of groups) {
      if (seen.has(group) || beside.has(group)) continue;

      const next = replica.touching(group);

      if (!next.length) continue;

      const lump = new Set([group, ...next]);

      for (const member of lump) for (const other of replica.touching(member)) lump.add(other);

      const left = [...lump].filter(member => !named.has(member));

      for (const member of lump) {
        seen.add(member);
        if (left.length && named.has(member)) beside.set(member, left);
      }
    }
  };

  const leftBehind = (placements: readonly PiecePlacement[]): ReaggieGroup[] => {
    if (!beside.size) return [];

    const groups = new Set(placements.map(({ pieceId }) => replica.groupOf(pieceId)));
    const left = new Set<ReaggieGroup>();

    for (const group of groups) {
      for (const other of (group && beside.get(group)) ?? [])
        if (!groups.has(other) && replica.group(other.id) === other && !isMine(other)) left.add(other);

      if (group) beside.delete(group);
    }

    return [...left];
  };

  const showSelected = (groups: readonly ReaggieGroup[]) => {
    const crossed = new Set(ownMoves.withParts(replica, ownMoves.groups().filter(isCrossed)));

    for (const group of groups)
      if (typeof group.selected === 'number' && group.selected !== desk.me) {
        selected.set(group, group.selected);
        if (crossed.has(group) || questions.has(group)) mayHang.add(group);
      }
  };

  const endSelections = () => {
    for (const [group, user] of selected) {
      if (replica.group(group.id) === group && group.selected === user) continue;

      selected.delete(group);
      desk.tell('onDeselect', replica.pieceIdsOf(group), playerIdOf(user));
    }
  };

  const hold = (groups: readonly ReaggieGroup[]) => {
    const byHolder = new Map<number, ReaggieGroup[]>();

    for (const group of groups) {
      const holder = holderOf(group);

      if (holder === undefined || holder === desk.me) continue;

      const held = byHolder.get(holder);

      if (held) held.push(group);
      else byHolder.set(holder, [group]);
    }

    for (const [holder, held] of byHolder) {
      const leads = held.flatMap(leadOf);

      noteBeside(held);
      if (leads.length) desk.tell('onGrabs', leads, playerIdOf(holder));
    }

    letGoBeside([...byHolder.values()].flat());
  };

  const sendGroups = (opcode: NamingOpcode, groups: readonly ReaggieGroup[]) => {
    if (groups.length)
      desk.send(
        encodeGroupIds(
          opcode,
          desk.me,
          groups.map(group => group.id),
        ),
      );
  };

  /** The same place, or the nearest where their server lets the group lie. */
  const kept = <T extends Point>(group: ReaggieGroup, to: T, rot = group.rot ?? 0): T => {
    if (!replica.room || isHidden(to)) return to;

    const { x, y } = keptOnBoard(replica.room, group, to, rot);

    if (x === to.x && y === to.y) return to;

    return Object.assign({}, to, { x, y });
  };

  const keepOnBoard = (groups: Iterable<ReaggieGroup>) => {
    for (const group of groups) {
      const { x, y } = kept(group, group);

      group.x = x;
      group.y = y;
    }
  };

  const sendPlaces = (opcode: PlacingOpcode, groups: readonly ReaggieGroup[]) => {
    if (groups.length)
      desk.send(
        encodePlacements(
          opcode,
          desk.me,
          groups.map(({ id, x, y }) => ({ id, x, y })),
        ),
      );

    if (opcode === Opcode.Drop) showTurned(groups.filter(group => turnedInHand.delete(group)));
  };

  const showTurned = (groups: readonly ReaggieGroup[]) => {
    if (!groups.length) return;

    setTimeout(() => {
      const lying = groups.filter(
        group => replica.group(group.id) === group && typeof group.dragged !== 'number',
      );

      dropped(placed(lying), playerIdOf(serverUser));
      hold(lying);
    });
  };

  const isFar = (group: ReaggieGroup, spot: GroupSpot) => {
    const set = replica.room?.sets[group.set];

    if (!set) return false;

    const side = Math.sqrt((set.width * set.height) / (set.sites?.length || set.cols * set.rows));

    return Math.hypot(group.x - spot.x, group.y - spot.y) > side / 2;
  };

  const landSoon = (groups: readonly ReaggieGroup[]) => {
    if (!groups.length) return;

    const timer = setTimeout(() => land(groups.filter(group => landing.get(group) === timer)), landingMs);

    for (const group of groups) landing.set(group, timer);
  };

  const land = (groups: readonly ReaggieGroup[]) => {
    const down = groups.filter(
      group => landing.delete(group) && isMine(group) && replica.group(group.id) === group,
    );

    if (!down.length) return;

    for (const group of down) delete group.dragged;

    keepOnBoard(down);
    sendPlaces(Opcode.Drop, down);

    const { left, joins } = join(down);

    if (joins) dropped(placed(left), playerIdOf(desk.me), joins);
  };

  /** The table lets go of a whole lump as soon as somebody else gets a piece of it. */
  const uncarry = (groups: ReadonlySet<ReaggieGroup>) => {
    settle();

    const alone: ReaggieGroup[] = [];

    for (const [lead, lump] of carried) {
      const rest = lump.groups.filter(({ group }) => !groups.has(group));

      if (rest.length === lump.groups.length) continue;

      carried.delete(lead);
      alone.push(...rest.map(({ group }) => group).filter(isMine));
    }

    for (const group of [...groups, ...alone]) unsent.delete(group);

    if (alone.length) putDownHere(alone);
  };

  const letGoBeside = (held: readonly ReaggieGroup[]) => {
    settle();

    const others = new Set(held);
    const alone: ReaggieGroup[] = [];

    for (const [lead, { groups, beside }] of carried) {
      if (!beside.some(({ set, index }) => others.has(replica.groupAt(set, index)!))) continue;

      carried.delete(lead);
      alone.push(...groups.map(({ group }) => group).filter(isMine));
    }

    for (const group of alone) unsent.delete(group);

    if (alone.length) putDownHere(alone);
  };

  const putDownHere = (groups: readonly ReaggieGroup[]) => {
    keepOnBoard(groups);

    for (const group of groups) {
      delete group.dragged;
      ownMoves.laid(group, Date.now());
    }

    sendPlaces(Opcode.Drop, groups);
    dropped(placed(groups), playerIdOf(desk.me));
  };

  const giveUp = (groups: readonly ReaggieGroup[], user: number) => {
    const mine = groups.filter(group => isMine(group) || group.selected === desk.me);

    uncarry(new Set(mine.filter(isMine)));

    for (const group of mine) {
      if (landing.delete(group) || !isMine(group)) continue;

      for (const lead of leadOf(group)) desk.tell('onSteal', lead, playerIdOf(user), playerIdOf(desk.me));
    }

    return mine;
  };

  const takeBack = (groups: readonly ReaggieGroup[]) => {
    const picked = giveUp(groups, serverUser).filter(group => group.selected === desk.me);

    for (const group of groups) {
      if (group.selected === undefined || group.selected === false) continue;

      delete group.selected;
    }

    endSelections();

    unselect(picked, serverUser);
  };

  const flush = () => {
    clearTimeout(timer);
    timer = undefined;
    settle();

    if (!unsent.size) return;

    sentAt = Date.now();
    keepOnBoard(unsent);
    sendPlaces(Opcode.Move, [...unsent]);
    if (unsent.size <= mostGliding) for (const group of unsent) ownMoves.carried(group);
    unsent.clear();
  };

  const flushSoon = () => {
    let moving = 0;

    for (const pieceId of waiting.keys()) moving += carried.get(pieceId)?.groups.length ?? 0;

    const wait = paceOf(Math.max(moving, unsent.size)) - (Date.now() - sentAt);

    if (wait <= 0) flush();
    else timer ??= setTimeout(flush, wait);
  };

  const allowed = (groups: readonly ReaggieGroup[]): ReaggieGroup[] => {
    if (!replica.room?.ext?.sticky) return [...groups];

    return groups.filter(({ id }) => {
      if (!tied.has(id) && tied.size < mostHeld) tied.add(id);

      return tied.has(id);
    });
  };

  const pick = (groups: readonly ReaggieGroup[]) => {
    const free = allowed(groups.filter(group => isFree(group) && !isMine(group)));

    ownMoves.heldAt(replica, free);

    for (const group of free) {
      group.dragged = desk.me;
      answers.delete(group);
      ownMoves.taken(group, Date.now());
    }

    keepOnBoard(free);
    sendPlaces(Opcode.Pick, free);
  };

  const lumpOf = (pieceId: string): ReaggieGroup[] => {
    const first = replica.groupOf(pieceId);
    const lump = new Set(first ? [first] : []);

    for (const group of lump) for (const other of replica.touching(group, isFree)) lump.add(other);

    return [...lump];
  };

  const grab = (pieceIds: readonly string[]) => {
    settle();

    const seen = new Set<ReaggieGroup>();

    for (const pieceId of pieceIds) {
      const lump = lumpOf(pieceId).filter(group => !seen.has(group));

      if (!lump.length) continue;

      for (const group of lump) {
        seen.add(group);
        landing.delete(group);
        relaid.delete(group);
      }

      carried.set(pieceId, {
        groups: lump.map(group => ({ group, dx: group.x - lump[0].x, dy: group.y - lump[0].y })),
        beside: lump
          .flatMap(group => replica.touching(group, isOthers))
          .map(({ set, indices: [index] }) => ({ set, index })),
      });
    }

    pick([...seen]);
  };

  /** All pieces of such a puzzle turn over with any one of them, and the server says where they come to lie. */
  const turnsWhole = (group: ReaggieGroup, spot: GroupSpot) =>
    !!replica.room?.flipping && !!replica.room.sets[group.set]?.linked && !!group.f !== spot.f;

  const flipsOf = (faces: readonly (readonly [ReaggieGroup, GroupSpot])[]) => {
    const asOne = faces.filter(([group, spot]) => isFar(group, spot)).length > 1;

    return faces.map(([group, { f }]) => ({
      id: group.id,
      f,
      ...(asOne && replica.room?.sets[group.set]?.linked ? { asOne } : {}),
    }));
  };

  const turnWhole = (faces: readonly (readonly [ReaggieGroup, GroupSpot])[]) => {
    if (!faces.length) return;

    desk.send(encodeFlips(desk.me, flipsOf(faces)));
    replica.flip(faces.map(([{ id }, { f, x, y }]) => ({ id, f, x, y })));
  };

  const face = (faces: readonly (readonly [ReaggieGroup, GroupSpot])[]) => {
    const flips = flipsOf(faces.filter(([group, spot]) => !!group.f !== spot.f));
    const turns: ReaggieTurn[] = [];

    for (const [group, spot] of faces) {
      if (!!group.f !== spot.f && replica.room?.flipping) {
        flipsAsked.set(group, (flipsAsked.get(group) ?? 0) + 1);
        replica.flip([{ id: group.id, f: spot.f, x: group.x, y: group.y }]);
      }

      if ((group.rot ?? 0) !== spot.rot && replica.room?.rotation) {
        turns.push({ id: group.id, rot: spot.rot });
        group.rot = spot.rot;
      }
    }

    if (flips.length && replica.room?.flipping) desk.send(encodeFlips(desk.me, flips));
    if (turns.length) desk.send(encodeTurns(desk.me, turns));
  };

  const carry = (placements: readonly PiecePlacement[]) => {
    for (const placement of placements)
      if (carried.has(placement.pieceId)) waiting.set(placement.pieceId, placement);

    if (waiting.size) flushSoon();
  };

  const settle = () => {
    if (!waiting.size) return;

    const faces: [ReaggieGroup, GroupSpot][] = [];

    for (const placement of waiting.values()) {
      const lump = carried.get(placement.pieceId);

      if (!lump) continue;

      const spot = replica.spotFrom(lump.groups[0].group, placement);

      for (const { group, dx, dy } of lump.groups) {
        if (!isMine(group)) continue;

        const to = { x: spot.x + dx, y: spot.y + dy, rot: spot.rot, f: spot.f };

        faces.push([group, kept(group, to, spot.rot)]);
      }
    }

    waiting.clear();
    face(faces);

    for (const [group, { x, y }] of faces) {
      group.x = x;
      group.y = y;
      unsent.add(group);
    }
  };

  const joinSoon = ({ set, indices: [index] }: ReaggieGroup) => {
    unjoined.set(`${set}-${index}`, { set, index });
    joinTimer ??= setTimeout(joinRest, 1000 / joinsPerSecond);
  };

  const joinRest = () => {
    const rest = [...unjoined.values()].flatMap(({ set, index }) => replica.groupAt(set, index) ?? []);

    forgetUnjoined();

    if (!desk.ready) return;

    const { left, joins } = join([...new Set(rest)].filter(group => !isOthers(group) && !isMine(group)));

    if (joins) dropped(placed(left), playerIdOf(desk.me), joins);
  };

  const forgetUnjoined = () => {
    clearTimeout(joinTimer);
    joinTimer = undefined;
    unjoined.clear();
  };

  const join = (groups: readonly ReaggieGroup[]): { left: ReaggieGroup[]; joins: number } => {
    const left = new Set<ReaggieGroup>();
    let joins = 0;

    for (const start of groups) {
      if (replica.group(start.id) !== start) continue;

      const mayJoin = (other: ReaggieGroup) =>
        other !== start &&
        !notLaid.has(other) &&
        (other.selected === undefined || other.selected === false || other.selected === desk.me) &&
        (other.dragged === undefined || other.dragged === false);

      for (;;) {
        const over = letGoOver.get(start);
        const isThere = over && over.lies.x === start.x && over.lies.y === start.y;
        const other =
          replica.touching(start, mayJoin)[0] ??
          (isThere ? replica.touching({ ...start, ...over.from }, mayJoin)[0] : undefined);

        if (!other) break;

        if (!joinsAllowed.take()) {
          joinSoon(start);
          break;
        }

        const { x, y } = kept(
          { ...start, indices: [...start.indices, ...other.indices] },
          replica.joined(other, start),
        );

        desk.send(encodeMerge(desk.me, { kept: start.id, merged: other.id, x, y }));
        ownMoves.joins(start, other, Date.now());
        left.delete(other);
        tied.delete(start.id);
        tied.delete(other.id);
        replica.merge(start.id, other.id, x, y);
        ownMoves.laid(start, Date.now());
        joins++;
      }

      left.add(start);
    }

    return { left: [...left], joins };
  };

  const spotOf = ({ x, y, rot = 0, f = false }: ReaggieGroup): GroupSpot => ({ x, y, rot, f });

  const isOldPlace = (group: ReaggieGroup, spot: GroupSpot) => {
    const again = relaid.get(group);

    return !!again && Date.now() - again.at < relaidMs && isNear(again.lies, spot);
  };

  const putDown = (placements: readonly PiecePlacement[], joins: number) => {
    settle();

    const spots = new Map<ReaggieGroup, GroupSpot>();
    const brought = new Set<ReaggieGroup>();
    const along: (readonly [ReaggieGroup, GroupSpot])[] = [];

    const lies = (group: ReaggieGroup, spot: GroupSpot) =>
      Math.abs(group.x - spot.x) < 0.01 &&
      Math.abs(group.y - spot.y) < 0.01 &&
      (group.rot ?? 0) === spot.rot &&
      !!group.f === spot.f;

    // Turning can bring a group over the edge: there it stays until it is moved.
    const lay = (group: ReaggieGroup, spot: GroupSpot) => {
      const at = !isMine(group) && lies(group, spot) ? spot : kept(group, spot, spot.rot);

      if (at.x === spot.x && at.y === spot.y) letGoOver.delete(group);
      else letGoOver.set(group, { from: { x: spot.x, y: spot.y }, lies: at });

      spots.set(group, at);
    };

    for (const placement of placements) {
      const group = replica.groupOf(placement.pieceId);
      const lump = carried.get(placement.pieceId)?.groups ?? [];

      if (group && !lump.length) brought.add(group);
      carried.delete(placement.pieceId);

      if (!group) continue;

      const told = replica.spotFrom(group, placement);
      const spot = !lump.length && isOldPlace(group, told) ? spotOf(group) : told;

      if (!spots.has(group)) lay(group, spot);

      for (const { group: other, dx, dy } of lump)
        if (other !== group && isMine(other))
          along.push([other, { x: spot.x + dx, y: spot.y + dy, rot: spot.rot, f: spot.f }]);
    }

    // The table may count fewer pieces to a lump than were carried here.
    for (const [group, spot] of along) if (!spots.has(group)) lay(group, spot);

    clearTimeout(timer);
    timer = undefined;
    unsent.clear();

    const asked = [...spots];

    if (landing.size) for (const [group] of asked) landing.delete(group);

    if (!joins) {
      turnWhole(asked.filter(([group, spot]) => !isMine(group) && turnsWhole(group, spot)));

      const loose = asked.filter(([group, spot]) => !isMine(group) && isFree(group) && !lies(group, spot));

      pick(loose.map(([group]) => group));
    }

    if (toLayAgain.length)
      toLayAgain = toLayAgain.filter(({ set, index }) => {
        const group = replica.groupAt(set, index);
        const spot = group && spots.get(group);

        // On return the table lays down what was in the hand where the room has it.
        return !group || !spot || lies(group, spot);
      });

    // What was laid while away can be in somebody else's hand or selection by now.
    const refused = asked.filter(
      ([group, spot]) => brought.has(group) && !isMine(group) && !isFree(group) && !lies(group, spot),
    );

    for (const [group] of refused) ownMoves.lose(group.set, group.indices);
    if (refused.length) tellLostSoon();

    const held = asked.filter(([group]) => isMine(group));
    const far = held.filter(([group, spot]) => !isHidden(group) && isFar(group, spot));
    const flying = new Set(far.length <= mostGliding ? far.map(([group]) => group) : []);
    const mine = held.filter(([group]) => !flying.has(group));

    face(held);

    for (const [group, spot] of held) {
      group.x = spot.x;
      group.y = spot.y;
      ownMoves.laid(group, Date.now());

      if (!flying.has(group)) delete group.dragged;
    }

    sendPlaces(Opcode.Move, [...flying]);
    landSoon([...flying]);

    const pulled = joins ? asked.filter(([group, spot]) => isFree(group) && !lies(group, spot)) : [];

    for (const [group, spot] of pulled) {
      ownMoves.taken(group, Date.now());
      group.x = spot.x;
      group.y = spot.y;
      ownMoves.laid(group, Date.now());
    }

    sendPlaces(
      Opcode.Drop,
      mine.map(([group]) => group),
    );

    const { left, joins: made } = join(mine.map(([group]) => group));
    const apart = pulled.map(([group]) => group).filter(group => replica.group(group.id) === group);

    pick(apart);
    for (const group of apart) delete group.dragged;
    sendPlaces(Opcode.Drop, apart);

    const others = asked.flatMap(([group]) => (replica.group(group.id) === group ? group : []));
    const isAll = !made && left.length === others.length;

    dropped(placed(isAll ? left : [...new Set([...left, ...others])]), playerIdOf(desk.me), made);
  };

  /** Lays again what their server took back with the lost connection, unless somebody has it by now. */
  const layAgain = (isReturn = false) => {
    const placements = toLayAgain.flatMap(({ set, index, lies, to }) => {
      const group = replica.groupAt(set, index);

      if (!group || isMine(group)) return [];

      if (!isFree(group) || !isNear(group, lies)) {
        if (!liesAs(group, to)) ownMoves.lose(set, group.indices);
        ownMoves.overtaken([group]);

        return [];
      }

      if (liesAs(group, to)) joinSoon(group);

      return liesAs(group, to) ? [] : replica.placementsOf({ ...group, ...to }, 1);
    });

    const laid = toLayAgain;

    toLayAgain = [];
    relaid.clear();
    if (placements.length) putDown(placements, 0);

    const named = new Set(replica.groupsOf(placements.map(({ pieceId }) => pieceId)));

    for (const { set, index, lies, again, to } of laid) {
      const group = replica.groupAt(set, index);

      if (!group || !(named.has(group) || liesAs(group, to))) continue;

      ownMoves.laidAgain(group, again);
      if (isReturn) relaid.set(group, { lies, at: Date.now() });
    }

    if (ownMoves.hasLost) tellLostSoon();
  };

  const justSilent = () => {
    const { from, to } = desk.lastSilence;

    return Date.now() - to < crossedMs ? { from, to } : undefined;
  };

  /** Before anything that others did in it is taken in: that makes this player's own moves be forgotten. */
  const noteSilence = () => {
    const { from, to } = desk.lastSilence;

    if (to === silentUntil) return;

    silentUntil = to;
    ownMoves.sentLate(from + heardEveryMs, to);
  };

  const forgetLost = () => {
    clearTimeout(lostTimer);
    lostTimer = undefined;
  };

  const tellLostSoon = () => {
    lostTimer ??= setTimeout(tellLost, settledMs);
  };

  const tellLost = () => {
    lostTimer = undefined;

    const count = ownMoves.takeLost();

    if (count) desk.tell('onPutBack', count);
  };

  const crossedSince = () => Math.min(Date.now() - crossedMs, justSilent()?.from ?? Infinity);
  const isCrossed = (group: ReaggieGroup) => ownMoves.touchedSince(group, crossedSince());

  /** A drop of a group that nobody holds makes the server answer with where the group lies. */
  const sendQuestion = (asked: readonly ReaggieGroup[]) => {
    const chosen = new Set(
      asked.filter(group => group.selected === desk.me && ownMoves.laidAt(replica, group)),
    );

    // Nobody else can have moved what this player has selected, but they can have turned it.
    for (const group of chosen) {
      const { x, y } = kept(group, ownMoves.laidAt(replica, group) ?? group);

      Object.assign(group, { x, y });
    }

    dropped(placed([...chosen]), playerIdOf(serverUser));

    const sent = ownMoves.withParts(replica, asked).filter(group => !isMine(group));

    if (!sent.length) return;

    for (const group of sent) {
      questions.set(group, (questions.get(group) ?? 0) + 1);
      awaited.set(group, (awaited.get(group) ?? 0) + 1);

      // What this player has selected is moved by it, without an answer.
      if (chosen.has(group)) answers.add(group);
      else answers.delete(group);
    }

    sendPlaces(Opcode.Drop, sent);

    clearTimeout(unansweredTimer);
    unansweredTimer = setTimeout(askUnanswered, unansweredMs);
  };

  const askUnanswered = () => {
    const open = [...questions.keys()].filter(group => replica.group(group.id) === group && !isMine(group));

    if (!desk.ready || !open.length) return;

    questions.clear();
    sendQuestion(open);
    clearTimeout(unansweredTimer);
  };

  /** What the server says can be older than what this player did last, which it says nothing about. */
  const askWhere = (groups: readonly ReaggieGroup[]): ReaggieGroup[] => {
    const asked = ownMoves.toAsk(
      groups.filter(group => !isMine(group)),
      crossedSince(),
    );

    sendQuestion(asked);

    return asked;
  };

  const askAfter = (groups: readonly ReaggieGroup[]): ReaggieGroup[] => {
    const asked = new Set(askWhere(groups));
    const crossed = groups.filter(group => !asked.has(group) && !isMine(group) && isCrossed(group));

    if (crossed.length) askSoon(crossed);

    return [...asked, ...crossed];
  };

  const askSoon = (groups: readonly ReaggieGroup[]) => {
    for (const group of groups) unsure.add(group);

    clearTimeout(unsureTimer);
    unsureTimer = setTimeout(askUnsure, unsureMs);
  };

  const askUnsure = () => {
    const lying = [...unsure].filter(
      group => replica.group(group.id) === group && typeof group.dragged !== 'number',
    );

    forgetUnsure();
    for (const group of lying) questions.delete(group);
    if (desk.ready) sendQuestion(lying);
  };

  const forgetUnsure = () => {
    clearTimeout(unsureTimer);
    unsure.clear();
  };

  const hearWhere = (groups: readonly ReaggieGroup[]) => {
    noteSilence();

    const lying = groups.filter(group => !isMine(group));
    const asked = new Set(askWhere(lying));

    const answered = lying.filter(group => !asked.has(group));

    ownMoves.judge(replica, answered);
    ownMoves.arrived(replica, answered);
    toLayAgain.push(...ownMoves.refused(replica, answered));
    if (toLayAgain.length) setTimeout(layAgain);
    if (ownMoves.hasLost) tellLostSoon();
  };

  const pickOut = (pieceIds: readonly string[]) => {
    settle();
    land(replica.groupsOf(pieceIds));

    const wanted = replica.groupsOf(pieceIds).filter(group => group.selected !== desk.me);
    const single = !!replica.room?.norectselect && !mayChangeRoom;
    const pickable = wanted.filter(isFree);
    const most = single ? Number(pickable.length > 0 && picksAllowed.take()) : undefined;
    const free = allowed(pickable.slice(0, most));

    ownMoves.heldAt(replica, free);

    for (const group of free) group.selected = desk.me;

    for (let at = 0; at < free.length; at += mostAtOnce)
      sendGroups(Opcode.Select, free.slice(at, at + mostAtOnce));

    const refused = wanted.filter(group => group.selected !== desk.me);

    unselect(
      refused.filter(group => !isOthers(group)),
      serverUser,
    );

    for (const group of refused.filter(isOthers))
      desk.tell('onSelect', replica.pieceIdsOf(group), playerIdOf(holderOf(group) ?? serverUser));
  };

  const unselect = (groups: readonly ReaggieGroup[], user: number) => {
    const pieceIds = piecesIn(groups);

    if (!pieceIds.length) return;

    desk.tell('onSelect', pieceIds, playerIdOf(user));
    desk.tell('onDeselect', pieceIds, playerIdOf(user));
  };

  const letGo = (pieceIds: readonly string[]) => {
    land(replica.groupsOf(pieceIds));

    const mine = replica.groupsOf(pieceIds).filter(group => group.selected === desk.me);

    for (const group of mine) delete group.selected;

    sendGroups(Opcode.Deselect, mine);
  };

  const markLocked = (groups: readonly ReaggieGroup[], locked: boolean) => {
    for (const group of groups) {
      group.locked = locked;

      if (locked) {
        delete group.selected;
        delete group.dragged;
      }
    }
  };

  /** The room locks nothing that somebody else holds or has selected. */
  const refuseLock = (groups: readonly ReaggieGroup[]) => {
    if (groups.length) desk.tell('onUnlock', piecesIn(groups), nobody);
  };

  const setLocked = (pieceIds: readonly string[], locked: boolean) => {
    settle();
    land(replica.groupsOf(pieceIds));

    const wanted = replica.groupsOf(pieceIds).filter(group => !!group.locked !== locked && !isHidden(group));
    const changed = locked ? wanted.filter(group => !isOthers(group)) : wanted;

    if (locked) refuseLock(wanted.filter(isOthers));
    if (!changed.length) return;

    if (replica.room?.nolockunlock && !mayChangeRoom) {
      desk.tell(locked ? 'onUnlock' : 'onLock', piecesIn(changed), nobody);

      return;
    }

    for (const group of changed)
      if (locked) locksAsked.add(group);
      else locksAsked.delete(group);

    markLocked(changed, locked);
    endSelections();
    sendGroups(locked ? Opcode.Lock : Opcode.Unlock, changed);
  };

  const placedBy = (view: DataView) => {
    const user = senderOf(view);

    return { user, sender: playerIdOf(user), placements: readPlacements(view) };
  };

  const locksFrom = (locked: boolean) => (view: DataView) => {
    const groups = replica.named(readGroupIds(view));
    const user = senderOf(view);

    const held = groups.filter(group => isOthers(group) || (isMine(group) && user !== desk.me));

    if (locked && user !== desk.me) giveUp(groups, user);
    if (locked) dropped(placed(held), playerIdOf(serverUser));

    const refused = user === desk.me && !locked ? groups.filter(group => locksAsked.has(group)) : [];

    if (user === desk.me) for (const group of groups) locksAsked.delete(group);

    markLocked(groups, locked);
    endSelections();
    refuseLock(refused);

    const pieceIds = piecesIn(refused.length ? groups.filter(group => !refused.includes(group)) : groups);

    if (pieceIds.length) desk.tell(locked ? 'onLock' : 'onUnlock', pieceIds, playerIdOf(user));
  };

  const faced = (groups: readonly ReaggieGroup[], user: number) => {
    const held = groups.filter(group => typeof group.dragged === 'number');
    const lying = groups.filter(group => typeof group.dragged !== 'number');
    const moved = leadsIn(held.filter(group => !isMine(group)));
    const turned = new Set(groups);

    for (const group of held.filter(isMine)) turnedInHand.add(group);

    for (const [lead, lump] of carried) {
      if (!lump.groups.some(({ group }) => turned.has(group))) continue;

      const [{ group: first }] = lump.groups;

      for (const member of lump.groups) {
        member.dx = member.group.x - first.x;
        member.dy = member.group.y - first.y;
      }

      moved.push(...replica.placementsOf(first).filter(({ pieceId }) => pieceId === lead));
    }

    moveTo(moved);

    dropped(placed(lying), playerIdOf(user));
    hold(lying);
  };

  const layNext = () => {
    clearTimeout(layTimer);

    const next = toLay.splice(0, mostAtOnce);

    for (const group of replica.groupsOf(next.map(({ pieceId }) => pieceId))) notLaid.delete(group);

    if (toLay.length) layTimer = setTimeout(layNext);
    else notLaid.clear();

    putDown(next, 0);
  };

  const layRest = () => {
    while (toLay.length) layNext();
  };

  const layDown = (placements: readonly PiecePlacement[], joins: number) => {
    if (toLay.length) {
      const again = new Set(placements.map(({ pieceId }) => pieceId));

      toLay = toLay.filter(({ pieceId }) => !again.has(pieceId));
      layRest();
    }

    clearTimeout(layTimer);
    notLaid.clear();

    if (joins || carried.size || placements.length <= mostAtOnce) return putDown(placements, joins);

    toLay = [...placements];
    noteNotLaid();

    layTimer = setTimeout(layNext);
  };

  const afterLaying =
    <Asked extends unknown[]>(act: (...asked: Asked) => void) =>
    (...asked: Asked) => {
      layRest();
      act(...asked);
    };

  const forget = () => {
    clearTimeout(layTimer);
    toLay = [];
    notLaid.clear();
    forgetUnsure();
    carried.clear();
    waiting.clear();
    unsent.clear();
    flipsAsked.clear();
    landing.clear();
    beside.clear();
    questions.clear();
    awaited.clear();
    relaid.clear();
    clearTimeout(unansweredTimer);
    answers.clear();
    mayHang.clear();
    steals.clear();
    turnedInHand.clear();
    forgetUnjoined();
  };

  const letGoAll = () => {
    const kept = new Set([
      ...[...carried.values()].flatMap(lump => lump.groups.map(({ group }) => group.id)),
      ...[...landing.keys()].map(group => group.id),
    ]);
    const mine = replica.groups().filter(group => group.selected === desk.me || kept.has(group.id));

    forget();

    const picked = mine.filter(group => group.selected === desk.me);
    const held = mine.filter(group => kept.has(group.id));

    for (const group of mine) {
      if (group.selected === desk.me) delete group.selected;
      if (isMine(group) || formerly.has(group.dragged as number)) delete group.dragged;
    }

    sendPlaces(Opcode.Drop, held);

    sendGroups(Opcode.Deselect, picked);
  };

  const noteNotLaid = () => {
    notLaid.clear();
    for (const group of replica.groupsOf(toLay.map(({ pieceId }) => pieceId))) notLaid.add(group);
  };

  return {
    leaving: layRest,
    entering: () => {
      forget();
      ownMoves.clear();
      toLayAgain = [];
      forgetLost();
      formerly.clear();
      tied.clear();
      mayChangeRoom = mayResize = false;
    },
    left: () => {
      forget();
      ownMoves.clear();
      toLayAgain = [];
      forgetLost();
      formerly.clear();
      selected.clear();
    },
    adopt: () => {
      letGoAll();
      tied.clear();
      toLayAgain = ownMoves.takenBack(replica);
      ownMoves.doubt(replica, desk.lastHeard);
      ownMoves.follow(replica);
      replica.lieAsBefore(ownMoves.unmoved(replica));
      forgetLost();
      if (ownMoves.hasLost) tellLostSoon();
    },
    resynced: (_room, again, isForAll) => {
      noteSilence();

      if (isForAll) tied.clear();

      if (!again) {
        ownMoves.clear();

        return letGoAll();
      }

      const apart = ownMoves.apartIn(replica, crossedSince());

      ownMoves.follow(replica);

      noteNotLaid();

      const nowOf = ({ set, indices }: ReaggieGroup) => replica.groupAt(set, indices[0]);
      const doubtful = [...unsure].map(nowOf);
      const asked = [...questions].map(([group, count]) => [nowOf(group), count] as const);
      const open = [...awaited].map(([group, count]) => [nowOf(group), count] as const);

      unsure.clear();
      for (const group of doubtful) if (group) unsure.add(group);

      questions.clear();
      for (const [group, count] of asked) if (group) questions.set(group, count);

      awaited.clear();
      for (const [group, count] of open) if (group) awaited.set(group, count);

      const answered = [...answers].map(nowOf);

      answers.clear();
      for (const group of answered) if (group) answers.add(group);

      // A join that the server refused has fallen apart.
      const hanging = [...mayHang].flatMap(({ set, indices }) =>
        indices.flatMap(index => replica.groupAt(set, index) ?? []),
      );

      mayHang.clear();
      for (const group of hanging) mayHang.add(group);

      flipsAsked.clear();
      unsent.clear();

      const gliding = isForAll ? [] : [...landing.keys()];
      const flying = gliding.flatMap(({ set, indices, x, y, rot = 0, f = false }) => {
        const now = indices.map(index => replica.groupAt(set, index)).find(group => group && isMine(group));

        return now ? [Object.assign(now, replica.spotAmong(now, { x, y, rot, f, indices }))] : [];
      });

      landing.clear();
      landSoon(flying);

      const alone: ReaggieGroup[] = [];

      // The groups are new objects: what this player carries is found again by its pieces, and stays in hand.
      for (const [lead, lump] of carried) {
        // Where a join is not in it yet, both parts stay in hand: the table has them as one.
        const spots = new Map(
          lump.groups.flatMap(({ group: { set, indices, x, y, rot = 0, f = false } }) =>
            indices.flatMap(index => {
              const now = replica.groupAt(set, index);

              return now ? [[now, replica.spotAmong(now, { x, y, rot, f, indices })] as const] : [];
            }),
          ),
        );
        const groups = [...spots].flatMap(([now, spot]) => {
          if (now.locked || (typeof now.selected === 'number' && now.selected !== desk.me)) {
            desk.tell('onSteal', lead, now.selected ? playerIdOf(now.selected) : nobody, playerIdOf(desk.me));
            delete now.dragged;

            return [];
          }

          now.dragged = desk.me;

          return [Object.assign(now, spot)];
        });
        const first = replica.groupOf(lead);

        groups.sort((one, other) => Number(other === first) - Number(one === first));

        if (groups.length && groups.length === spots.size)
          carried.set(lead, {
            groups: groups.map(group => ({ group, dx: group.x - groups[0].x, dy: group.y - groups[0].y })),
            beside: lump.beside,
          });
        else {
          carried.delete(lead);
          alone.push(...groups);
        }
      }

      if (alone.length) putDownHere(alone);

      const inHand = new Set([
        ...landing.keys(),
        ...[...carried.values()].flatMap(({ groups }) => groups.map(({ group }) => group)),
      ]);

      // The room can be older than the drop that this player sent last.
      for (const group of replica.groups()) if (isMine(group) && !inHand.has(group)) delete group.dragged;

      const own = ownMoves
        .groups()
        .filter(group => ownMoves.laidAt(replica, group) || ownMoves.isLate(group));

      if (isForAll) {
        toLayAgain = [];
        ownMoves.replaced();
      }

      const split = () => ownMoves.groups().filter(group => isCrossed(group) && ownMoves.isParted(group));
      const parts = isForAll ? [] : ownMoves.withParts(replica, split());

      hearWhere(own);

      // So it can be older than the last question about what others took from this player.
      const heard = new Set(own);
      const unasked = new Set(
        ownMoves.groups().filter(group => !heard.has(group) && !isMine(group) && isCrossed(group)),
      );

      // Sent to this player alone, it is also what a refused question gets for an answer.
      const unanswered = isForAll
        ? []
        : [...questions.keys()].filter(group => !isMine(group) && !unasked.has(group));

      if (unasked.size + unanswered.length) askSoon([...unasked, ...unanswered]);

      // It can also be older than what this player joined since, and the server tells nobody of their own joins.
      const parted = isForAll
        ? []
        : [...new Set([...split(), ...apart])].filter(group => !isMine(group) && !questions.has(group));

      if (parted.length) sendQuestion(parted);

      // An answer to an earlier question, or about one part alone, doesn't say what is joined.
      if (parts.length) askSoon(parts);
    },
    state: () => {
      selected.clear();
      showSelected(replica.groups());

      return {};
    },
    stated: () => {
      followed.clear();
      beside.clear();
      hold(replica.groups());
    },
    settle,
    sends: {
      grab: afterLaying(pieceId => grab([pieceId])),
      grabs: afterLaying(grab),
      steal: afterLaying(pieceId => {
        const group = replica.groupOf(pieceId);

        if (!group) return;

        if (replica.room?.ext?.sticky && tied.size) return hold([group]);

        steals.add(group.id);
        desk.send(encodeGroupIds(Opcode.ForceRelease, desk.me, [group.id]));
      }),
      move: (pieceId, x, y) => carry([{ pieceId, x, y }]),
      moves: carry,
      drop: afterLaying((pieceId, x, y) => putDown([{ pieceId, x, y }], 0)),
      dropMany: (placements, _since, joins = 0) => layDown(placements, joins),
      select: afterLaying(pickOut),
      deselect: afterLaying(letGo),
      lock: afterLaying(pieceIds => setLocked(pieceIds, true)),
      unlock: afterLaying(pieceIds => setLocked(pieceIds, false)),
    },
    texts: {
      // Nothing can be sent before the room is ready, which it is right after this.
      ready: () => {
        formerly.add(desk.me);
        if (toLayAgain.length) setTimeout(() => layAgain(true));
      },
      users: message => {
        const users = (message['users'] as { id: number; isHost?: unknown }[] | undefined) ?? [];

        const rights = rightsOf(users.find(user => user.id === desk.me)?.isHost);

        mayChangeRoom = rights.has('ChangeRoomSettings');
        mayResize = rights.has('ResizeBoard');

        const now = new Set(users.map(({ id }) => id));
        const isGone = (holder: unknown) =>
          typeof holder === 'number' && holder !== desk.me && present.has(holder) && !now.has(holder);
        const left = replica.groups().filter(group => isGone(group.dragged) || isGone(group.selected));

        for (const group of left) {
          if (isGone(group.dragged)) delete group.dragged;
          if (isGone(group.selected)) delete group.selected;
        }

        endSelections();
        dropped(placed(left), playerIdOf(serverUser));
        present = now;
      },
      update: message => {
        if (replica.update((message['room'] as Partial<ReaggieRoom> | undefined) ?? {})) desk.tellState();
      },
      push_groups: message => {
        const moved = replica.upsert((message['groups'] as ReaggieGroup[] | undefined) ?? []);

        endSelections();
        dropped(moved, playerIdOf(serverUser));
      },
      reselect: () =>
        desk.send({
          type: 'reselect',
          gids: replica
            .groups()
            .filter(group => group.selected === desk.me)
            .map(group => group.id),
        }),
      cleanup_layout: message => {
        const began = (message['initialLayout'] as ReaggieGroup[] | undefined) ?? [];
        const places = replica.tidied(began);

        if (!places.length) return;

        const { w, h } = lackingFor(replica.room!, places, began);

        if (mayResize && (w || h)) desk.say(`/grow ${w} ${h}`);

        for (let at = 0; at < places.length; at += placesAtOnce)
          desk.send({ type: 'cleanup_positions', groups: places.slice(at, at + placesAtOnce) });
      },
      position_correction: message => {
        const groups = replica.move((message['groups'] as ReaggiePlacement[] | undefined) ?? []);

        land(groups);

        const refused = groups.filter(group => !isMine(group));

        dropped(placed(refused), playerIdOf(serverUser));
        hold(refused);

        // The server takes a question for a drop, and doesn't answer it, where it counts the group as this player's.
        // And one answer more than there were questions was to something that this player sent before.
        const doubtful = refused.filter(
          group => (questions.get(group) ?? 0) > 1 || (answers.has(group) && isCrossed(group)),
        );

        // Each message has its own answer: with a group in it that was not asked about, it is to an earlier one.
        if (groups.every(group => questions.has(group)))
          for (const group of groups) if (questions.delete(group) && !isMine(group)) answers.add(group);

        ownMoves.refusedAt(
          replica,
          refused.filter(group => !awaited.get(group)),
        );
        for (const group of groups) awaited.set(group, Math.max((awaited.get(group) ?? 0) - 1, 0));

        hearWhere(refused);
        if (doubtful.length) askSoon(doubtful);
      },
    },
    opcodes: {
      [Opcode.Pick]: view => {
        noteSilence();

        const { user, placements } = placedBy(view);

        noteBeside(replica.named(placements.map(({ id }) => id)));

        const groups = replica.move(placements);

        giveUp(groups, user);
        // Who picks it up elsewhere than where this player laid it had not heard of that yet.
        if (!formerly.has(user))
          ownMoves.overtaken(
            groups.filter(
              group => !isCrossed(group) || isNear(ownMoves.laidAt(replica, group) ?? group, group),
            ),
          );

        for (const group of groups) {
          group.dragged = user;
          followed.add(group.id);
        }

        hold(groups);

        moveTo(leadsIn(groups));
      },
      [Opcode.Move]: view => {
        noteSilence();

        const { user, placements } = placedBy(view);

        noteBeside(replica.named(placements.map(({ id }) => id)).filter(group => !isMine(group)));

        // What this player holds was moved before the server gave it to them: they say where it goes.
        const groups = replica.move(
          placements.filter(({ id, x, y }) => {
            const group = replica.group(id);

            if (group?.dragged !== desk.me) return true;

            ownMoves.layBefore(group, { x, y });

            return false;
          }),
        );

        const isPutBack = (group: ReaggieGroup) => formerly.has(user) || followed.has(group.id);
        const lying = groups.filter(group => typeof group.dragged !== 'number' && !group.locked);
        const free = user === serverUser ? [] : lying.filter(group => holderOf(group) === undefined);
        const chosen = lying.filter(group => holderOf(group) !== undefined);
        // Who selected a group carries it only once they have picked it up.
        const putBack = new Set([
          ...free.filter(isPutBack),
          ...chosen.filter(group => holderOf(group) !== user || formerly.has(user)),
        ]);
        const taken = free.filter(group => !isPutBack(group));
        // The table leaves a locked piece where it is when it is moved, not when it is laid down.
        const locked = new Set(groups.filter(group => typeof group.dragged !== 'number' && group.locked));

        // Their server may end the connection that was lost only after this player is back.
        const again = new Set<ReaggieGroup | undefined>();

        if (formerly.has(user)) {
          for (const taken of ownMoves.takenBack(replica)) {
            const group = replica.groupAt(taken.set, taken.index);

            if (!group || !putBack.has(group)) continue;

            again.add(group);
            toLayAgain.push(taken);
          }

          if (toLayAgain.length) setTimeout(layAgain);
        }

        for (const group of taken) group.dragged = user;

        hold(taken);
        dropped(placed([...putBack, ...locked]), playerIdOf(serverUser));
        hold([...putBack]);

        const moved = groups.filter(group => !putBack.has(group) && !locked.has(group));

        moveTo(leadsIn(moved.filter(isOthers)));
        moveTo(placed(moved.filter(group => holderOf(group) === undefined)));

        const asked = new Set(
          user === serverUser ? [] : askAfter([...lying, ...locked].filter(group => !again.has(group))),
        );

        ownMoves.overtaken(groups.filter(group => !asked.has(group) && !isCrossed(group)));
      },
      [Opcode.Drop]: view => {
        noteSilence();

        const { user, sender, placements } = placedBy(view);
        const groups = replica.move(placements);

        if (user === serverUser) takeBack(groups);
        else moveTo(leadsIn(groups.filter(isOthers)));

        for (const group of groups) {
          delete group.dragged;
          followed.add(group.id);
        }

        dropped(placed(groups), sender);
        hold(groups);

        const asked = new Set(user === serverUser ? [] : askAfter(groups));

        // Under the number that this player had, it is their own drop that comes in late.
        if (!formerly.has(user)) ownMoves.overtaken(groups.filter(group => !asked.has(group)));
      },
      [Opcode.Merge]: view => {
        noteSilence();

        const merge = readMerge(view);

        if (!merge) return;

        const [kept, other] = [replica.group(merge.kept), replica.group(merge.merged)];

        if (kept && other && kept !== other) ownMoves.goesInto(kept, other);

        const lockedAlong = kept && other && !kept.locked !== !other.locked && (kept.locked ? other : kept);
        const newlyLocked = lockedAlong ? piecesIn([lockedAlong]) : [];
        const joined = replica.merge(merge.kept, merge.merged, merge.x, merge.y);

        endSelections();
        dropped(joined, playerIdOf(senderOf(view)), 1);
        if (newlyLocked.length) desk.tell('onLock', newlyLocked, nobody);
        askAfter(replica.groupsOf(joined.map(({ pieceId }) => pieceId)));
      },
      [Opcode.Select]: view => {
        const groups = replica.named(readGroupIds(view));
        const user = senderOf(view);
        const carried = groups.filter(group => typeof group.dragged === 'number');

        giveUp(groups, user);

        for (const group of groups) {
          group.selected = user;
          if (!isMine(group)) continue;

          delete group.dragged;
          mayHang.add(group);
        }

        endSelections();
        showSelected(groups);

        const pieceIds = piecesIn(groups);

        if (pieceIds.length) desk.tell('onSelect', pieceIds, playerIdOf(user));

        // Their server takes no more moves of the hand that it was selected out of: there the carrying ends.
        dropped(placed(carried), playerIdOf(user));
        hold(groups);
      },
      [Opcode.Deselect]: view => {
        const groups = replica.named(readGroupIds(view));
        const user = senderOf(view);
        const mine = groups.filter(group => group.selected === desk.me);
        const others = groups.filter(group => group.selected !== desk.me);

        for (const group of groups) {
          delete group.selected;
          delete group.dragged;
        }

        endSelections();

        dropped(placed(others), playerIdOf(user));
        unselect(mine, user);
        if (user === serverUser) return;

        const asked = new Set(askAfter(others));
        // Who leaves lets go of their own selection only.
        const hanging = others.filter(group => mayHang.delete(group) && !asked.has(group));

        if (hanging.length) sendQuestion(hanging);
      },
      [Opcode.ForceRelease]: view => {
        const user = senderOf(view);
        const named = replica.named(readGroupIds(view));

        uncarry(new Set(named.filter(group => (holderOf(group) ?? user) !== user)));

        for (const group of named) {
          // A selection that the server refuses is answered with a release under this player's own number.
          if (user === desk.me && !steals.delete(group.id) && isOthers(group)) continue;

          const holder = landing.delete(group) ? undefined : holderOf(group);

          delete group.dragged;
          delete group.selected;

          if (holder === undefined) continue;

          if (holder === user) {
            unselect([group], user);
            continue;
          }

          endSelections();

          for (const lead of leadOf(group)) desk.tell('onSteal', lead, playerIdOf(user), playerIdOf(holder));

          if (user !== desk.me) dropped(replica.placementsOf(group), playerIdOf(user));
        }
      },
      [Opcode.Rot]: view => {
        for (const { id, rotp } of readRots(view)) {
          const group = replica.group(id);

          if (group) group.rotp = rotp;
        }
      },
      [Opcode.SetCommitted]: view => {
        for (let at = 1; at + 1 < view.byteLength; at += 2) tied.add(view.getUint16(at, true));
      },
      [Opcode.UnsetCommitted]: view => void tied.delete(view.getUint16(1, true)),
      [Opcode.Lock]: locksFrom(true),
      [Opcode.Unlock]: locksFrom(false),
      [Opcode.Rotate]: view => faced(replica.turn(readTurns(view)), senderOf(view)),
      [Opcode.Flip]: view => {
        const user = senderOf(view);
        const flips = readFlips(view).flatMap(flip => {
          const group = user === desk.me ? replica.group(flip.id) : undefined;
          const asked = group && flipsAsked.get(group);

          if (!group || !asked) return [flip];

          if (asked > 1) flipsAsked.set(group, asked - 1);
          else flipsAsked.delete(group);

          // The answer to this client's own flip comes after it has moved the group on.
          return asked > 1 || !!group.f === flip.f ? [] : [{ ...flip, x: group.x, y: group.y }];
        });

        const groups = replica.flip(flips);

        if (user === desk.me)
          ownMoves.overtaken(groups.filter(group => replica.room?.sets[group.set]?.linked));

        faced(groups, user);
      },
      [Opcode.NewSet]: view => {
        const { room } = replica;

        if (!room) return;

        const added = JSON.parse(
          new TextDecoder().decode(new Uint8Array(view.buffer, view.byteOffset + 1, view.byteLength - 1)),
        ) as { new_board: [number, number]; set: ReaggieSet; groups: ReaggieGroup[] };

        desk.adopt({
          ...room,
          boardWidth: added.new_board[0],
          boardHeight: added.new_board[1],
          sets: [...room.sets, added.set],
          groups: [...replica.groups(), ...added.groups],
        });
      },
    },
  };
};
