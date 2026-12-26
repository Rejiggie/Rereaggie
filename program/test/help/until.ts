import assert from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';

export async function until(isTrue: () => boolean | Promise<boolean>): Promise<void> {
  for (let turn = 0; turn < 400 && !(await isTrue()); turn++) await pause(25);

  assert.ok(await isTrue());
}
