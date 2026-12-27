import { Point, Size } from 'rejiggie-client/shapes/plane.s';

export interface LyingBox extends Point, Size {
  id: number;
  pieces: number;
  asOne?: boolean;
}

const reachOf = (pieces: number) => Math.min(1 + 0.7 * Math.sqrt(Math.max(0, pieces - 1)), 4.5);

/** For each group the line it turns over about: the middle of all that lies close together, as jiggie.fun does. */
export function flipLines(boxes: readonly LyingBox[], pieceSide: number): Map<number, number> {
  const parents = boxes.map((_, at) => at);
  const rootOf = (at: number): number => {
    while (parents[at] !== at) at = parents[at] = parents[parents[at]];

    return at;
  };
  const join = (a: number, b: number) => void (parents[rootOf(a)] = rootOf(b));

  const around = boxes.map(({ x, y, width, height, pieces }) => {
    const reach = reachOf(pieces) * pieceSide;

    return {
      left: x - width / 2 - reach,
      right: x + width / 2 + reach,
      top: y - height / 2 - reach,
      bottom: y + height / 2 + reach,
    };
  });
  const ats = boxes.map((_, at) => at);
  const block = ats.filter(at => boxes[at].asOne);
  const free = ats.filter(at => !boxes[at].asOne).sort((a, b) => around[a].left - around[b].left);

  for (const at of block) join(at, block[0]);

  free.forEach((at, order) => {
    const one = around[at];

    for (let next = order + 1; next < free.length && around[free[next]].left <= one.right; next++) {
      const other = around[free[next]];

      if (other.top <= one.bottom && one.top <= other.bottom) join(at, free[next]);
    }
  });

  const spans = new Map<number, [number, number]>();

  boxes.forEach(({ x, width }, at) => {
    const [left, right] = spans.get(rootOf(at)) ?? [Infinity, -Infinity];

    spans.set(rootOf(at), [Math.min(left, x - width / 2), Math.max(right, x + width / 2)]);
  });

  return new Map(
    boxes.map(({ id }, at) => {
      const [left, right] = spans.get(rootOf(at)) as [number, number];

      return [id, (left + right) / 2];
    }),
  );
}
