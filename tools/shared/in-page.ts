/** The parts of the page's own objects that the checks use. They are within reach only in a development build. */
export interface PageParts {
  ng: { getComponent(element: Element): Component };
  check: InPage;
}

interface Component {
  tabletop: TabletopPart;
  reaggie: ReaggiePart;
  use(renderer: string): void;
}

interface PiecePart {
  id: string;
  puzzle: number;
  at: number;
  x: number;
  y: number;
  homeX: number;
  homeY: number;
  turn?: number;
  flipped?: boolean;
  outline: { left: number; top: number; right: number; bottom: number };
  neighbors: readonly number[];
}

interface TabletopPart {
  pieces: readonly PiecePart[];
  spots: unknown;
  isDragging: boolean;
  isSliding: boolean;
  surface: { isIdle: boolean; drawCount: number; view: { x: number; y: number; scale: number } };
  holderOf(pieceId: string): string | undefined;
  room: {
    state(): string;
    transport(): string | null;
    pending(): number;
    unsent(): unknown[];
    notices(): readonly { id?: number; kind: string; event?: string; count?: number }[];
    chat(): readonly { text: string; sequence: number }[];
    say(text: string): void;
  };
  renderer(): string | undefined;
  grabAt(x: number, y: number): boolean;
  dragTo(x: number, y: number): void;
  release(): void;
  selectInRect(rect: { fromX: number; fromY: number; toX: number; toY: number }): void;
  carried: readonly PiecePart[];
  clearSelection(): void;
  isLocked(id: string): boolean;
  joinedSides(piece: PiecePart): number;
}

interface GroupPart {
  id: number;
  set: number;
  x: number;
  y: number;
  rot?: number;
  f?: boolean;
  locked?: boolean;
  dragged?: number;
  selected?: number;
  indices: number[];
}

interface ReaggiePart {
  tell(event: string, ...told: unknown[]): void;
  replica: {
    groups(): GroupPart[];
    touching(group: GroupPart): GroupPart[];
    placementsOf(group: GroupPart): { pieceId: string; x: number; y: number }[];
    room?: { boardWidth: number; boardHeight: number };
    toBoard(x: number, y: number): { x: number; y: number };
    spotFrom(group: GroupPart, placement: object): { x: number; y: number; rot: number; f: boolean };
  };
}

export interface Laid {
  piece: string;
  x: number;
  y: number;
}

export interface Seen {
  groups: GroupPart[];
  astray: string[];
  torn: string[];
  spots: Record<string, [x: number, y: number]>;
  reach: number;
}

export interface PageLog {
  told: { at: number; text: string }[];
  pieces: string[];
}

export interface Standing {
  isConnected: boolean;
  waiting: number;
  isBusy: boolean;
}

export type InPage = ReturnType<typeof install>;

/** Runs in the page, so it may use nothing from outside itself. */
export function install(most = 20_000) {
  const { check: before } = window as unknown as { check?: never };

  if (before) return before;

  const parts = window as unknown as PageParts;
  const tabletop = () => parts.ng.getComponent(document.querySelector('rejiggie-tabletop')!).tabletop;
  const replica = () => parts.ng.getComponent(document.querySelector('ng-component')!).reaggie.replica;
  const wait = (ms: number) => new Promise(done => setTimeout(done, ms));
  const nameOf = (piece: PiecePart) => `${piece.puzzle}:${piece.at}`;
  const centerOf = ({ x, y, outline }: PiecePart) => ({
    x: x + (outline.left + outline.right) / 2,
    y: y + (outline.top + outline.bottom) / 2,
  });
  const log: PageLog['told'] = [];
  const hub = parts.ng.getComponent(document.querySelector('ng-component')!).reaggie;
  const tell = hub.tell.bind(hub);
  const brief = (told: unknown): string =>
    Array.isArray(told)
      ? `[${told.slice(0, 25).map(brief).join(' ')}${told.length > 25 ? ` and ${told.length - 25} more` : ''}]`
      : told && typeof told === 'object' && 'pieceId' in told
        ? Object.values(told)
            .map(each => (typeof each === 'number' ? Math.round(each) : each))
            .join(',')
        : String(told);

  hub.tell = (event, ...told) => {
    log.push({ at: Date.now(), text: `${event} ${told.map(brief).join(' ').slice(0, 1500)}` });
    if (log.length > most) log.shift();
    tell(event, ...told);
  };

  const known = new Set<unknown>();
  let told = 0;
  const hear = () => {
    for (const notice of tabletop().room.notices()) {
      if (notice.kind !== 'away' || known.has(notice)) continue;

      known.add(notice);
      told += notice.count ?? 0;
    }
  };

  const check = {
    async drag(chances: number[], isSelection: boolean): Promise<Laid[]> {
      const table = tabletop();
      const pieces = table.pieces;
      const { room } = replica();

      // The page is just leaving this room.
      if (!room) return [];

      const { boardWidth, boardHeight } = room;
      const [start, end] = [replica().toBoard(0, 0), replica().toBoard(boardWidth, boardHeight)];
      const inside = () => 0.15 + 0.7 * chance();
      let next = 0;
      const chance = () => chances[next++ % chances.length];
      const piece = pieces[Math.floor(chance() * pieces.length)];
      const from = centerOf(piece);
      const beside = pieces.filter(
        other => other.puzzle === piece.puzzle && piece.neighbors.includes(other.at) && other !== piece,
      );
      const other = chance() < 0.6 ? beside[Math.floor(chance() * beside.length)] : undefined;
      const to =
        other && !isSelection
          ? {
              x: from.x + other.x - piece.x + piece.homeX - other.homeX,
              y: from.y + other.y - piece.y + piece.homeY - other.homeY,
            }
          : { x: start.x + (end.x - start.x) * inside(), y: start.y + (end.y - start.y) * inside() };

      if (isSelection)
        table.selectInRect({
          fromX: from.x - 300,
          fromY: from.y - 200,
          toX: from.x + 300,
          toY: from.y + 200,
        });
      if (!table.grabAt(from.x, from.y)) return [];

      const held = [...table.carried];
      const steps = 3 + Math.floor(chance() * 9);

      for (let step = 1; step <= steps; step++) {
        table.dragTo(from.x + ((to.x - from.x) * step) / steps, from.y + ((to.y - from.y) * step) / steps);
        await wait(16 + chance() * 50);
      }

      // A returning line lays down what is in the hand; a piece that somebody else had first sends the others back.
      const hasEnded = !table.isDragging;

      if (!hasEnded) table.release();
      if (isSelection) table.clearSelection();
      for (let looks = 0; hasEnded && table.isSliding && looks < 60; looks++) await wait(50);

      const now = new Map(table.pieces.map(each => [each.id, each]));

      return held.flatMap(({ id }) => {
        const each = now.get(id);

        return each ? [{ piece: nameOf(each), x: each.x, y: each.y }] : [];
      });
    },

    say(text: string) {
      tabletop().room.say(text);
    },

    where(chance: number): { x: number; y: number } {
      const { pieces, surface } = tabletop();
      const { x, y } = centerOf(pieces[Math.floor(chance * pieces.length)]);
      const { left, top } = document.querySelector('canvas.j-tabletop')!.getBoundingClientRect();

      return {
        x: left + (x + surface.view.x) * surface.view.scale,
        y: top + (y + surface.view.y) * surface.view.scale,
      };
    },

    standing(): Standing {
      const { room, isDragging } = tabletop();

      hear();

      return {
        isConnected: room.state() === 'connected' && room.transport() === 'outside',
        waiting: room.pending() + room.unsent().length,
        isBusy: isDragging,
      };
    },

    putBack(): number {
      hear();

      const since = told;

      told = 0;

      return since;
    },

    log(): PageLog {
      const pieces = new Map(tabletop().pieces.map(piece => [piece.id, piece]));

      return {
        told: log,
        pieces: replica()
          .groups()
          .flatMap(group => {
            const { id, x, y, rot, locked, dragged, selected } = group;
            const inRoom = JSON.stringify({ id, x, y, rot, locked, dragged, selected });

            return replica()
              .placementsOf(group)
              .map(({ pieceId }) => {
                const piece = pieces.get(pieceId);

                if (!piece) return `${pieceId} in the room ${inRoom}`;

                const { x, y, turn } = piece;
                const shown = JSON.stringify({ x, y, turn, holder: tabletop().holderOf(pieceId) });

                return `${nameOf(piece)} ${pieceId} in the room ${inRoom} on the table ${shown}`;
              });
          }),
      };
    },

    see(): Seen {
      const table = tabletop();
      const copy = replica();
      const pieces = new Map(table.pieces.map(piece => [piece.id, piece]));
      const astray: string[] = [];
      const torn: string[] = [];
      const lumpOf = new Map<string, GroupPart>();
      const groups = copy.groups();

      void table.spots;

      for (const group of groups)
        for (const { pieceId } of copy.placementsOf(group)) {
          const piece = pieces.get(pieceId);

          lumpOf.set(pieceId, group);

          if (!piece) {
            astray.push(`${pieceId} is not on the table`);
            continue;
          }

          const spot = copy.spotFrom(group, {
            pieceId,
            x: piece.x,
            y: piece.y,
            turn: piece.turn,
            flipped: piece.flipped,
          });

          if (Math.abs(spot.x - group.x) > 0.6 || Math.abs(spot.y - group.y) > 0.6)
            astray.push(
              `${nameOf(piece)} is shown ${Math.round(spot.x - group.x)},${Math.round(spot.y - group.y)} off`,
            );
          if (table.isLocked(pieceId) !== !!group.locked)
            astray.push(`${nameOf(piece)} is shown locked wrongly`);
        }

      const at = new Map(table.pieces.map(piece => [nameOf(piece), piece]));

      for (const piece of table.pieces) {
        const sides = table.joinedSides(piece);

        piece.neighbors.forEach((neighbor, side) => {
          const other = neighbor < 0 ? undefined : at.get(`${piece.puzzle}:${neighbor}`);

          if (!other) return;

          const isJoined = !!(sides & (1 << side));
          const isOne = lumpOf.get(piece.id) === lumpOf.get(other.id);

          if (isJoined === isOne) return;

          // Two lumps that lie against each other look joined and are carried together.
          const [one, two] = [lumpOf.get(piece.id)!, lumpOf.get(other.id)!];

          if (isJoined && copy.touching(one).includes(two)) return;

          torn.push(`${nameOf(piece)} and ${nameOf(other)} ${isJoined ? 'look joined' : 'look loose'}`);
        });
      }

      return {
        groups: groups.map(({ id, set, x, y, rot = 0, f = false, locked = false, indices }) => ({
          id,
          set,
          x,
          y,
          rot,
          f,
          locked,
          indices: [...indices],
        })),
        astray,
        torn,
        reach: (table.pieces[0].outline.right - table.pieces[0].outline.left) * 0.4,
        spots: Object.fromEntries(table.pieces.map(piece => [nameOf(piece), [piece.x, piece.y]])),
      };
    },
  };

  parts.check = check;

  return check;
}
