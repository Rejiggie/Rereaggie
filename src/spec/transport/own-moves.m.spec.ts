import { ReaggieGroup } from '../../app/transport/frames.s';
import { OwnMoves } from '../../app/transport/own-moves.m';

const groupOf = (index: number) => ({ set: 0, x: index, y: 0, indices: [index] }) as unknown as ReaggieGroup;

describe('the moves of this player', () => {
  const lay = (moves: OwnMoves, groups: readonly ReaggieGroup[], now: number) => {
    for (const group of groups) moves.taken(group, now);
    for (const group of groups) moves.laid(group, now);
  };

  it('forgets what was laid more than a minute ago', () => {
    const moves = new OwnMoves();
    const [first, second, third] = [0, 1, 2].map(groupOf);

    lay(moves, [first], 0);
    lay(moves, [second], 50_000);
    expect(moves.groups()).toEqual([first, second]);

    lay(moves, [third], 61_000);
    expect(moves.groups()).toEqual([second, third]);
  });

  it('looks for old ones once when thousands are laid together', () => {
    const moves = new OwnMoves();
    const walked = jest.spyOn(Map.prototype, Symbol.iterator);

    lay(
      moves,
      Array.from({ length: 2000 }, (_, index) => groupOf(index)),
      0,
    );

    expect(walked.mock.calls.length).toBe(1);
    walked.mockRestore();
    expect(moves.groups().length).toBe(2000);
  });
});
