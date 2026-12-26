import assert from 'node:assert/strict';
import type { IncomingMessage } from 'node:http';
import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, describe, mock, test } from 'node:test';
import { OpenPages } from '../src/open-pages.ts';

describe('the open pages', () => {
  let pages: OpenPages;
  let endings: number;

  const open = () => {
    const line = new PassThrough();

    pages.add({ headers: { 'sec-websocket-key': 'key' } } as unknown as IncomingMessage, line);

    return line;
  };

  beforeEach(() => {
    mock.timers.enable({ apis: ['setTimeout'] });
    endings = 0;
    pages = new OpenPages({ first: 1000, after: 400, empty: 30 }, () => endings++);
  });

  afterEach(() => mock.timers.reset());

  test('none ever came: it is over after the first patience', () => {
    mock.timers.tick(999);
    assert.equal(endings, 0);
    mock.timers.tick(1);
    assert.equal(endings, 1);
  });

  test('while one is open it is never over, and neither at a reload', () => {
    const [one, other] = [open(), open()];

    one.emit('close');
    mock.timers.tick(5000);
    assert.equal(endings, 0);

    other.emit('close');
    mock.timers.tick(399);
    open().emit('close');
    mock.timers.tick(399);
    assert.equal(endings, 0);
    mock.timers.tick(1);
    assert.equal(endings, 1);
  });

  test('a window may stay empty for a while, and not for longer', async () => {
    assert.equal(await pages.isAskedFor(), false);
    pages.ask();
    assert.equal(await pages.isAskedFor(), true);
  });

  test('another page is waited for, and no longer than a browser may take', async () => {
    open();

    const isAnotherThere = pages.another();

    open();
    assert.equal(await isAnotherThere, true);
    assert.equal(await pages.another(), false);
  });

  test('a second start in the last moment gives a new window its time', () => {
    open().emit('close');
    mock.timers.tick(399);
    pages.expect();
    mock.timers.tick(999);
    assert.equal(endings, 0);
    mock.timers.tick(1);
    assert.equal(endings, 1);
  });
});
