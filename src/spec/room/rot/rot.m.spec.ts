import { leftOfGroup, rots } from '../../../app/room/rot/rot.m';

const minute = 60_000;
const began = 1_000_000;

const leftAfter = (minutes: number, indices = [0, 1], isSticky = false) =>
  leftOfGroup({ rotp: began, indices }, isSticky, began + minutes * minute);

describe('leftOfGroup', () => {
  it('keeps a group whole for a minute and has it gone after five', () => {
    expect([0, 1, 3, 5, 60].map(minutes => leftAfter(minutes))).toEqual([1, 1, 0.5, 0, 0]);
  });

  it('leaves a loose piece whole, except in a sticky room', () => {
    expect(leftAfter(3, [0])).toBe(1);
    expect(leftAfter(3, [0], true)).toBe(0.5);
  });

  it('leaves a group nobody has moved yet whole', () => {
    expect(leftOfGroup({ indices: [0, 1] }, false, began)).toBe(1);
  });
});

describe('rots', () => {
  it('ends with the puzzle', () => {
    expect(rots({ ext: { rotting: true } })).toBe(true);
    expect(rots({ ext: { rotting: true }, endTime: 5 })).toBe(false);
    expect(rots({ ext: {} })).toBe(false);
    expect(rots(undefined)).toBe(false);
  });
});
