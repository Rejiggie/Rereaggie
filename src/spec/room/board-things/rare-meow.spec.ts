import { isRareMeow } from '../../../app/room/board-things.m';

describe('the other sound of a cat', () => {
  it('comes once in a hundred', () => {
    expect(Array.from({ length: 100 }, (_, at) => isRareMeow(at / 100)).filter(Boolean)).toHaveLength(1);
  });
});
