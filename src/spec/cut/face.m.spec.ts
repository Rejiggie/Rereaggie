import { placementOf } from 'rejiggie-client/tabletop/moving/printed.m';
import { FaceTransform, facesOf, nameOf } from '../../app/cut/face.m';
import { ReaggieSet } from '../../app/transport/frames.s';

const set = (part: Partial<ReaggieSet> = {}): ReaggieSet => ({
  image: 'a.png',
  width: 1200,
  height: 800,
  imageWidth: 600,
  imageHeight: 400,
  cols: 3,
  rows: 2,
  ...part,
});

const spot = ([a, b, c, d, e, f]: readonly number[], x: number, y: number) =>
  [a * x + c * y + e, b * x + d * y + f].map(value => Math.round(value) + 0);

describe('facesOf', () => {
  it('leaves a front that lies whole alone', () => {
    expect(facesOf(set({ xf: [1, 0, 0, 0, 1, 0] }), 'a', undefined)).toEqual({});
    expect(facesOf(set(), 'a', undefined)).toEqual({});
  });

  it('has a turned front and every back drawn over', () => {
    const faces = facesOf(set({ xf: [0, 1, 0, -1, 0, 1] }), 'a', 'b');

    expect(faces.front?.at).toEqual([0, 1, 0, -1, 0, 1]);
    expect(faces.back).toEqual({ url: 'b', at: [1, 0, 0, 0, 1, 0], width: 600, height: 400 });
  });

  it('names one picture apart for each way it lies', () => {
    const one = facesOf(set({ xf: [0, 1, 0, -1, 0, 1] }), 'a', undefined).front!;
    const other = facesOf(set({ xf: [-1, 0, 1, 0, -1, 1] }), 'a', undefined).front!;

    expect(nameOf(one)).not.toBe(nameOf(other));
  });

  it('gives every video a face, with a name for each puzzle and pace', () => {
    const film = (part: Partial<ReaggieSet>, at = 0) =>
      facesOf(set({ image: 'a.webm', ...part }), 'a', undefined, at).front!;

    expect(film({}).film).toEqual({ set: 0, speed: 1, resets: false });
    expect(film({ speed: 0.5, speedReset: true }).film).toEqual({ set: 0, speed: 0.5, resets: true });
    expect(new Set([film({}), film({}, 1), film({ speed: 0.5 }), film({ hold: 2 })].map(nameOf)).size).toBe(
      4,
    );
    expect(facesOf(set({ image2: 'b.mp4', hold2: 4 }), 'a', 'b', 3).back?.film).toMatchObject({
      set: 3,
      hold: 4,
    });
  });
});

describe('placementOf', () => {
  const puzzle = { width: 600, height: 400 };

  it('fills the puzzle with a picture that lies whole', () => {
    const drawn = placementOf([1, 0, 0, 0, 1, 0], { width: 300, height: 100 }, puzzle);

    expect(spot(drawn, 0, 0)).toEqual([0, 0]);
    expect(spot(drawn, 300, 100)).toEqual([600, 400]);
  });

  it('leaves a square picture its shape between two bare strips', () => {
    const padded: FaceTransform = [1.5, 0, -0.25, 0, 1, 0];
    const drawn = placementOf(padded, { width: 100, height: 100 }, puzzle);

    expect(spot(drawn, 0, 0)).toEqual([100, 0]);
    expect(spot(drawn, 100, 100)).toEqual([500, 400]);
  });

  it('turns a picture a quarter clockwise', () => {
    const drawn = placementOf([0, 1, 0, -1, 0, 1], { width: 400, height: 600 }, puzzle);

    expect(spot(drawn, 0, 600)).toEqual([0, 0]);
    expect(spot(drawn, 0, 0)).toEqual([600, 0]);
  });
});
