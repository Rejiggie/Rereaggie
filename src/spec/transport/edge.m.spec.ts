import { keptOnBoard, leastBoard } from '../../app/transport/edge.m';
import { ReaggieGroup, ReaggieRoom, ReaggieSet } from '../../app/transport/frames.s';

type Lump = Pick<ReaggieGroup, 'set' | 'indices' | 'rot'>;
type Spot = { x: number; y: number };

const clamp = (min: number, v: number, max: number) => Math.min(Math.max(min, v), max);

function theirSize({ indices }: Lump, set: ReaggieSet): { w: number; h: number } {
  if (set.sites?.length) {
    const at = set.sites.map(([x, y]) => ({
      x: x * (set.width / set.imageWidth),
      y: y * (set.height / set.imageHeight),
    }));
    const nearest = (index: number) => {
      const distances = at
        .map(({ x, y }) => (x - at[index].x) ** 2 + (y - at[index].y) ** 2)
        .filter(distance => distance > 0);

      return distances.length
        ? Math.sqrt(Math.min(...distances))
        : Math.sqrt((set.width * set.height) / at.length);
    };
    const known = indices.filter(index => at[index]);

    if (!known.length) return { w: 1, h: 1 };

    const half = Math.min(...known.map(nearest)) / 2;
    const [xs, ys] = [known.map(index => at[index].x), known.map(index => at[index].y)];
    const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];

    return {
      w: maxX - minX + Math.min(half, minX) + Math.min(half, set.width - maxX),
      h: maxY - minY + Math.min(half, minY) + Math.min(half, set.height - maxY),
    };
  }

  const cols = indices.map(index => index % set.cols);
  const rows = indices.map(index => Math.floor(index / set.cols));

  return {
    w: (Math.max(...cols) - Math.min(...cols) + 1) * (set.pieceWidth || set.width / set.cols),
    h: (Math.max(...rows) - Math.min(...rows) + 1) * (set.pieceHeight || set.height / set.rows),
  };
}

function theirSpot(room: ReaggieRoom, lump: Lump, sent: Spot): Spot & { corrected: boolean } {
  let { w, h } = theirSize(lump, room.sets[lump.set]);

  if (lump.rot === 1 || lump.rot === 3) [w, h] = [h, w];

  const x = w >= room.boardWidth ? room.boardWidth / 2 : clamp(w / 2, sent.x, room.boardWidth - w / 2);
  const y = h >= room.boardHeight ? room.boardHeight / 2 : clamp(h / 2, sent.y, room.boardHeight - h / 2);

  return { x, y, corrected: Math.fround(x) !== sent.x || Math.fround(y) !== sent.y };
}

describe('the edge of the board', () => {
  let seed = 1;

  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const between = (least: number, most: number) => least + random() * (most - least);
  const whole = (least: number, most: number) => Math.floor(between(least, most + 1));

  const gridSet = (): ReaggieSet => {
    const [cols, rows] = [whole(1, 12), whole(1, 12)];
    const [width, height] = [between(80, 2500), between(80, 2500)];
    const own = random() < 0.3 ? { pieceWidth: between(20, 200), pieceHeight: between(20, 200) } : {};

    return { image: 'a.png', width, height, imageWidth: 600, imageHeight: 400, cols, rows, ...own };
  };

  const cellSet = (): ReaggieSet => {
    const [imageWidth, imageHeight] = [whole(200, 2000), whole(200, 2000)];
    const sites = Array.from({ length: random() < 0.1 ? 1 : whole(2, 60) }, (): [number, number] => [
      between(0, imageWidth),
      between(0, imageHeight),
    ]);

    if (random() < 0.3) sites.push([...sites[0]]);

    return {
      image: 'a.png',
      width: between(80, 2500),
      height: between(80, 2500),
      imageWidth,
      imageHeight,
      cols: 1,
      rows: 1,
      pieceWidth: 1,
      pieceHeight: 1,
      sites,
    };
  };

  const lumpOf = (room: ReaggieRoom): Lump => {
    const set = whole(0, room.sets.length - 1);
    const { sites, cols, rows } = room.sets[set];
    const count = sites?.length ?? cols * rows;
    const size = random() < 0.4 ? 1 : whole(1, Math.min(count, 25));

    return {
      set,
      rot: whole(0, 3),
      indices: [...new Set(Array.from({ length: size }, () => whole(0, count - 1)))],
    };
  };

  const roomOf = (): ReaggieRoom =>
    ({
      boardWidth: between(600, 9000),
      boardHeight: between(600, 9000),
      sets: [gridSet(), cellSet()],
    }) as ReaggieRoom;

  it('comes no nearer than their server lets it, by the largest group as it lies', () => {
    seed = 11;

    for (let round = 0; round < 500; round++) {
      const room = roomOf();
      const lumps = Array.from({ length: whole(0, 6) }, () => lumpOf(room));
      const sizes = lumps.map(lump => {
        const { w, h } = theirSize(lump, room.sets[lump.set]);

        return lump.rot === 1 || lump.rot === 3 ? { w: h, h: w } : { w, h };
      });

      const least = leastBoard(room, lumps);

      expect(least.w).toBeCloseTo(Math.max(1, ...sizes.map(({ w }) => w)), 6);
      expect(least.h).toBeCloseTo(Math.max(1, ...sizes.map(({ h }) => h)), 6);
    }
  });

  it('is kept to as their server does, so that it never puts a group back from there', () => {
    let kept = 0;

    seed = 7;

    for (let round = 0; round < 8000; round++) {
      const room = roomOf();
      const lump = lumpOf(room);
      const { boardWidth, boardHeight } = room;
      const theirs = theirSpot(room, lump, { x: 0, y: 0 });
      const at = {
        x: random() < 0.3 ? theirs.x + between(-0.001, 0.001) : between(-0.5, 1.5) * boardWidth,
        y:
          random() < 0.3 ? boardHeight - theirs.y + between(-0.001, 0.001) : between(-0.5, 1.5) * boardHeight,
      };
      const spot = keptOnBoard(room, lump, at, lump.rot ?? 0);
      const sent = { x: Math.fround(spot.x), y: Math.fround(spot.y) };
      const answer = theirSpot(room, lump, sent);
      const wanted = theirSpot(room, lump, at);

      expect(answer.corrected).toBe(false);
      expect(Math.abs(spot.x - wanted.x)).toBeLessThan(0.002);
      expect(Math.abs(spot.y - wanted.y)).toBeLessThan(0.002);

      // A join is compared with what was sent without rounding.
      if (answer.x !== boardWidth / 2) expect(answer.x).toBe(sent.x);
      if (answer.y !== boardHeight / 2) expect(answer.y).toBe(sent.y);

      if (wanted.x !== at.x || wanted.y !== at.y) kept++;
    }

    expect(kept).toBeGreaterThan(4000);
  });

  it('is found anew for a group that has grown', () => {
    const room = {
      boardWidth: 6000,
      boardHeight: 4000,
      sets: [{ ...gridSet(), width: 1200, height: 800, cols: 3, rows: 2, pieceWidth: 0, pieceHeight: 0 }],
    } as unknown as ReaggieRoom;
    const lump = { set: 0, indices: [0] };

    expect(keptOnBoard(room, lump, { x: 0, y: 0 }, 0)).toEqual({ x: 200, y: 200 });

    lump.indices.push(1);

    expect(keptOnBoard(room, lump, { x: 0, y: 0 }, 0)).toEqual({ x: 400, y: 200 });
    expect(keptOnBoard(room, lump, { x: 0, y: 0 }, 1)).toEqual({ x: 200, y: 400 });
  });
});
