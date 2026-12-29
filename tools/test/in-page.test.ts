import assert from 'node:assert/strict';
import { test } from 'node:test';
import { install } from '../shared/in-page.ts';

function pageWith(notices: object[]) {
  const room = { state: () => 'connected', transport: () => 'outside', pending: () => 0, unsent: () => [] };
  const component = {
    tabletop: { room: { ...room, notices: () => notices }, isDragging: false },
    reaggie: { tell: () => undefined },
  };

  Object.assign(globalThis, {
    window: { ng: { getComponent: () => component } },
    document: { querySelector: () => ({}) },
  });

  return install();
}

test('moves that the page said were put back count once, and from none in a page loaded anew', () => {
  const notices: object[] = [{ kind: 'away', count: 2 }, { kind: 'table' }];
  const check = pageWith(notices);

  check.standing();
  assert.equal(check.putBack(), 2);
  assert.equal(check.putBack(), 0);
  notices.push({ kind: 'away', count: 3 });
  assert.equal(check.putBack(), 3);
  assert.equal(pageWith([{ kind: 'away', count: 1 }]).putBack(), 1);
});

test('a page that is asked again, as after going to another room, keeps one record of what it was told', () => {
  const check = pageWith([]);

  assert.equal(install(), check);
});
