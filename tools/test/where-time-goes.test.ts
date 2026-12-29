import assert from 'node:assert/strict';
import { test } from 'node:test';
import { costsOf, type Traced } from '../shared/where-time-goes.ts';

const named = (name: string, pid: number, tid: number, is: string): Traced => ({
  name,
  ph: 'M',
  pid,
  tid,
  ts: 0,
  args: { name: is },
});
const took = (name: string, pid: number, tid: number, from: number, ms: number): Traced => ({
  name,
  ph: 'X',
  pid,
  tid,
  ts: from * 1000,
  dur: ms * 1000,
});
const threads = [
  named('process_name', 1, 0, 'Renderer'),
  named('thread_name', 1, 1, 'CrRendererMain'),
  named('thread_name', 1, 2, 'Compositor'),
  named('process_name', 2, 0, 'GPU Process'),
  named('thread_name', 2, 1, 'CrGpuMain'),
];

test('what happens within something else counts once', () => {
  const costs = costsOf([
    ...threads,
    took('RunTask', 1, 1, 0, 10),
    took('FireAnimationFrame', 1, 1, 1, 8),
    took('FunctionCall', 1, 1, 2, 6),
    took('Layout', 1, 1, 3, 2),
    took('RunTask', 1, 1, 20, 5),
    took('Layout', 1, 1, 21, 3),
  ]);

  assert.deepEqual(costs, { 'page: layout': 5, 'forced layouts': 1, 'page: script': 6, 'page: other': 4 });
});

test('the threads beside the page are counted whole', () => {
  const costs = costsOf([
    ...threads,
    took('RunTask', 1, 2, 0, 3),
    took('Draw', 1, 2, 1, 1),
    took('RunTask', 2, 1, 0, 7),
  ]);

  assert.deepEqual(costs, { compositor: 3, 'graphics: main': 7 });
});
