import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Dice } from '../shared/dice.ts';

test('the same seed throws the same, and another seed does not', () => {
  const [one, same, other] = [3, 3, 4].map(seed => {
    const dice = new Dice(seed);

    return Array.from({ length: 20 }, () => dice.int(1, 1000));
  });

  assert.deepEqual(one, same);
  assert.notDeepEqual(one, other);
  assert.ok(one.every(value => value >= 1 && value <= 1000));
});

test('a heavier weight comes more often', () => {
  const dice = new Dice(1);
  const thrown = Array.from({ length: 1000 }, () => dice.weighted({ often: 9, seldom: 1, never: 0 }));

  assert.ok(thrown.filter(name => name === 'often').length > 850);
  assert.ok(thrown.includes('seldom'));
  assert.ok(!thrown.includes('never'));
});
