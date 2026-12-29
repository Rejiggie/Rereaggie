import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Ledger } from '../shared/ledger.ts';
import type { Onlooker } from '../shared/onlooker.ts';
import type { Doing } from '../shared/told.ts';

function repeatsOf(...doings: [name: string, kind: Doing['kind'], x: number][]): string[] {
  const told = doings.map(([name, kind, x], at) => ({ name, kind, x, y: 0, at: at * 1000, piece: '0:1' }));

  return new Ledger({ doings: told } as unknown as Onlooker).repeats(new Set(['Juno']));
}

test('a page that misses a piece breaks nothing, and the other moves are still looked at', () => {
  const lumps = [0, 1].map(piece => ({ set: 0, pieces: [piece] }));
  const ledger = new Ledger({ doings: [], markings: [], lumps } as unknown as Onlooker);

  ledger.lay('Juno', [
    { piece: '0:0', x: 5, y: 5 },
    { piece: '0:1', x: 5, y: 5 },
  ]);

  const lost = ledger.lostMoves({ '0:1': [90, 90] }, 10).get('Juno') ?? [];

  assert.equal(lost.length, 1);
  assert.match(lost[0], /^0:1 /);
});

test('a piece that somebody else has selected since it was laid is not looked at', () => {
  const lumps = [{ set: 0, pieces: [1] }];

  const lostWhenSelectedBy = (name: string) => {
    const markings = [{ name, kind: 'select', piece: '0:1', at: Date.now() + 1000 }];
    const ledger = new Ledger({ doings: [], markings, lumps } as unknown as Onlooker);

    ledger.lay('Juno', [{ piece: '0:1', x: 5, y: 5 }]);

    return ledger.lostMoves({ '0:1': [90, 90] }, 10).size;
  };

  assert.equal(lostWhenSelectedBy('Vesper'), 0);
  assert.equal(lostWhenSelectedBy('Juno'), 1);
});

test('a move laid again over that of somebody else is found', () => {
  const found = repeatsOf(
    ['Juno', 'pick', 10],
    ['Juno', 'drop', 50],
    ['Vesper', 'pick', 50],
    ['Vesper', 'drop', 90],
    ['Juno', 'pick', 90],
    ['Juno', 'drop', 50],
  );

  assert.equal(found.length, 1);
});

test('a move laid again after the server undid it and all that followed is no fault', () => {
  const found = repeatsOf(
    ['Juno', 'pick', 10],
    ['Juno', 'drop', 50],
    ['Juno', 'move', 10],
    ['Vesper', 'pick', 10],
    ['Vesper', 'drop', 90],
    ['Vesper', 'move', 10],
    ['Juno', 'pick', 10],
    ['Juno', 'drop', 50],
  );

  assert.deepEqual(found, []);
});

test('a piece laid on its old spot by hand is no repeat, also when a stalled line brings it late', ({
  mock,
}) => {
  mock.timers.enable({ apis: ['Date'], now: 0 });

  const doings = (
    [
      ['Juno', 'pick', 10, 1000],
      ['Juno', 'drop', 50, 2000],
      ['Vesper', 'pick', 50, 3000],
      ['Vesper', 'drop', 90, 4000],
      ['Juno', 'pick', 90, 70_000],
      ['Juno', 'drop', 50, 70_000],
    ] as const
  ).map(([name, kind, x, at]) => ({ name, kind, x, y: 0, at, piece: '0:1' }));
  const laidAt = (...spots: [at: number, x: number][]) => {
    const ledger = new Ledger({ doings } as unknown as Onlooker);

    for (const [at, x] of spots) {
      mock.timers.setTime(at);
      ledger.lay('Juno', [{ piece: '0:1', x, y: 0 }]);
    }

    return ledger.repeats(new Set(['Juno']));
  };

  assert.deepEqual(laidAt([1900, 500], [60_000, 500]), []);
  assert.equal(laidAt([1900, 500], [60_000, 700]).length, 1);
});

test('a piece put down where it was picked up is no repeat', () => {
  const found = repeatsOf(
    ['Juno', 'pick', 10],
    ['Juno', 'drop', 50],
    ['Vesper', 'pick', 50],
    ['Vesper', 'drop', 50],
    ['Juno', 'pick', 50],
    ['Juno', 'drop', 50],
  );

  assert.deepEqual(found, []);
});

test('a move laid again from where the piece had lain before is no fault, as the server undid it all', () => {
  const found = repeatsOf(
    ['Juno', 'pick', 10],
    ['Juno', 'drop', 30],
    ['Juno', 'pick', 30],
    ['Juno', 'drop', 50],
    ['Juno', 'move', 10],
    ['Vesper', 'pick', 10],
    ['Vesper', 'drop', 90],
    ['Vesper', 'move', 10],
    ['Juno', 'pick', 10],
    ['Juno', 'drop', 50],
  );

  assert.deepEqual(found, []);
});

test('a piece that the server puts back for a player who left with it in hand is no repeat', () => {
  const held = (pickedAt: number) =>
    [
      { name: 'Juno', kind: 'pick', x: 10, at: 0 },
      { name: 'Juno', kind: 'drop', x: 50, at: 1000 },
      { name: 'Vesper', kind: 'pick', x: 50, at: 2000 },
      { name: 'Vesper', kind: 'drop', x: 90, at: 3000 },
      { name: 'Vesper', kind: 'move', x: 50, at: 4000 },
      { name: 'Juno', kind: 'pick', x: 50, at: pickedAt },
      { name: 'Juno', kind: 'drop', x: 70, at: 45_000 },
      { name: 'Juno', kind: 'pick', x: 70, at: 50_000 },
      { name: 'Juno', kind: 'move', x: 50, at: 60_000 },
      { name: 'Juno', kind: 'drop', x: 50, at: 60_000 },
    ].map(doing => ({ ...doing, y: 0, piece: '0:1' }));
  const found = (pickedAt: number) =>
    new Ledger({ doings: held(pickedAt) } as unknown as Onlooker).repeats(new Set(['Juno']));

  assert.deepEqual(found(35_000), []);
  assert.equal(found(20_000).length, 1);
});

test('a piece that its player lays on an earlier spot themselves is no repeat', () => {
  const at = Date.now();
  const doings = [
    { name: 'Juno', kind: 'pick', x: 10, at: at - 5000 },
    { name: 'Juno', kind: 'drop', x: 50, at: at - 4000 },
    { name: 'Vesper', kind: 'pick', x: 50, at: at - 3000 },
    { name: 'Vesper', kind: 'drop', x: 90, at: at - 2000 },
    { name: 'Juno', kind: 'pick', x: 90, at: at - 100 },
    { name: 'Juno', kind: 'drop', x: 50, at },
  ].map(doing => ({ ...doing, y: 0, piece: '0:1' }));
  const ledger = new Ledger({ doings } as unknown as Onlooker);

  assert.equal(ledger.repeats(new Set(['Juno'])).length, 1);

  ledger.lay('Juno', [{ piece: '0:1', x: 50, y: 0 }]);
  assert.deepEqual(ledger.repeats(new Set(['Juno'])), []);
});
