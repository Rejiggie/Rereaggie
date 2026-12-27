import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { newFunnyId, readFunny, toFun, toFunny, unitOf } from '../../../app/room/board-fun/fun.m';
import { readMessage } from '../../../app/transport/codec.m';
import { ReaggieRoom } from '../../../app/transport/frames.s';
import { ReaggieReplica } from '../../../app/transport/replica.m';

function frame(kind: number, id: number, length = 23): DataView {
  const view = new DataView(new ArrayBuffer(length));

  view.setUint8(1, 4);
  view.setUint8(2, kind);
  view.setInt32(3, id, true);

  if (length >= 19) {
    view.setFloat32(7, 100, true);
    view.setFloat32(11, 200, true);
    view.setFloat32(15, 0.5, true);
  }

  if (length >= 23) {
    view.setUint16(19, 5, true);
    view.setUint16(21, 6, true);
  }

  return view;
}

function replicaOf(change: Partial<ReaggieRoom> = {}): ReaggieReplica {
  const { frames } = JSON.parse(
    readFileSync(join(__dirname, '../../fixtures/recorded-room.json'), 'utf8'),
  ) as { frames: { text?: string }[] };
  const { text } = frames
    .flatMap(({ text }) => (text ? readMessage(text) : []))
    .find(m => m.type === 'room')!;
  const replica = new ReaggieReplica();

  replica.adopt({ ...(text!['room'] as ReaggieRoom), ...change });

  return replica;
}

describe('what their server says of a chuu or a lick', () => {
  it('is that it comes on a piece or on the table', () => {
    expect(readFunny(frame(0, 7))).toEqual({ id: 7, x: 100, y: 200, scale: 0.5, gid: 5, pid: 6 });
    expect(readFunny(frame(1, 7, 19))).toEqual({ id: 7, x: 100, y: 200, scale: 0.5 });
  });

  it('is left alone when it goes, is cut off or is unknown', () => {
    expect(readFunny(frame(2, 7, 7))).toBeUndefined();
    expect(readFunny(frame(2, 7))).toBeUndefined();
    expect(readFunny(frame(0, 7, 19))).toBeUndefined();
    expect(readFunny(frame(3, 7))).toBeUndefined();
    expect(readFunny(new DataView(new ArrayBuffer(3)))).toBeUndefined();
  });

  it('names by its number which of the two it is', () => {
    const replica = replicaOf();
    const kindOf = (id: number) => toFun(replica, { id, x: 0, y: 0, scale: 0.25 })?.kind;

    expect(kindOf(newFunnyId('chuu', () => 0.999))).toBe('chuu');
    expect(kindOf(newFunnyId('lick', () => 0))).toBe('lick');
  });
});

describe('a chuu on the table', () => {
  it('is told by its middle, and touches the table where it was put', () => {
    const replica = replicaOf();
    const unit = unitOf(replica);
    const at = replica.toBoard(1000, 700);
    const funny = toFunny(replica, { kind: 'chuu', ...at, scale: 0.5 * unit }, 7)!;

    expect(funny).toEqual({
      id: 7,
      x: expect.closeTo(1000 - 206, 6),
      y: expect.closeTo(700 - 150, 6),
      scale: expect.closeTo(0.5, 6),
    });
    expect(toFun(replica, funny)).toEqual({
      id: 7,
      kind: 'chuu',
      x: expect.closeTo(at.x, 6),
      y: expect.closeTo(at.y, 6),
      scale: expect.closeTo(0.5 * unit, 6),
    });
  });

  it.each([0.3, 1, 1.5, 2, 4])('is as large as it hung at the pointer, at a zoom of %d', zoom => {
    const replica = replicaOf();
    const unit = unitOf(replica);
    const hanging = unit / Math.min(1, Math.max(0.5, zoom * unit)) / 4;
    const funny = toFunny(replica, { kind: 'chuu', x: 0, y: 0, scale: hanging }, 7)!;

    expect(unit).not.toBeCloseTo(1, 2);
    expect(toFun(replica, funny)!.scale).toBeCloseTo(hanging, 10);
  });

  it('is told and drawn within the sizes their page keeps to', () => {
    const replica = replicaOf();
    const scaleOf = (scale: number) => toFun(replica, { id: 7, x: 0, y: 0, scale })!.scale / unitOf(replica);

    const toldScale = (scale: number) =>
      toFunny(replica, { kind: 'chuu', x: 0, y: 0, scale: scale * unitOf(replica) })!.scale;

    expect([0, NaN, 100].map(scaleOf)).toEqual([0.25, 0.25, 0.5].map(scale => expect.closeTo(scale, 6)));
    expect([0.1, 0.3, 2].map(toldScale)).toEqual([0.25, 0.3, 0.5].map(scale => expect.closeTo(scale, 6)));
  });
});

describe('a lick on a piece', () => {
  const facings = [0, 1, 2, 3].flatMap(rot => [false, true].map(f => ({ rot, f })));

  it.each(facings)('comes back on the same spot of a piece that lies as $rot, $f', ({ rot, f }) => {
    const replica = replicaOf({ rotation: true, flipping: true });
    const [group] = replica.groups();

    Object.assign(group, { rot, f });

    const [pieceId] = replica.pieceIdsOf(group);
    const { width, height } = replica.sizeOf(pieceId)!;
    const own = { x: width * 0.2, y: height * 0.7 };
    const funny = toFunny(replica, { kind: 'lick', ...own, scale: 0.25 * unitOf(replica), pieceId }, 0x8001)!;

    expect(funny).toMatchObject({ gid: group.id, pid: group.indices[0] });
    expect(toFun(replica, funny)).toEqual({
      id: 0x8001,
      kind: 'lick',
      x: expect.closeTo(own.x, 6),
      y: expect.closeTo(own.y, 6),
      scale: expect.closeTo(0.25 * unitOf(replica), 6),
      pieceId,
    });
  });

  it('is told from the middle of the piece, turned as their page turns it back', () => {
    const replica = replicaOf({ rotation: true });
    const [group] = replica.groups();
    const [pieceId] = replica.pieceIdsOf(group);
    const toldAt = (rot: number) => {
      group.rot = rot;

      const { x, y } = toFunny(replica, { kind: 'lick', x: 0, y: 0, scale: 0.25, pieceId })!;

      return { x, y };
    };
    const upright = toldAt(0);
    const quarter = toldAt(1);

    expect(quarter.x).toBeCloseTo(upright.y, 6);
    expect(quarter.y).toBeCloseTo(-upright.x, 6);
  });

  it('is not shown or told when the piece is not there', () => {
    const replica = replicaOf();

    expect(toFun(replica, { id: 7, x: 0, y: 0, scale: 0.25, gid: 60_000, pid: 0 })).toBeUndefined();
    expect(toFunny(replica, { kind: 'chuu', x: 0, y: 0, scale: 0.25, pieceId: 'p-9-99' })).toBeUndefined();
  });
});
