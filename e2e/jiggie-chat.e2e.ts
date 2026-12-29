import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import {
  closeAll,
  drawNote,
  drawnThere,
  isLocal,
  joinPieces,
  lines,
  localContext,
  makeRoom,
  openHere,
  openThere,
  say,
  sayThere,
} from './jiggie-server';

test.skip(!isLocal, 'Needs a local Reaggie server: set REAGGIE_LOCAL to its origin.');

const shots = 'test-results/pictures';

test.beforeAll(() => {
  mkdirSync(shots, { recursive: true });
});

test.afterEach(({ browser }) => closeAll(browser));

test('links, hidden parts, quotes and line ends read the same on both pages', async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(120_000);

  const { id } = await makeRoom();
  const [ours, theirs] = await Promise.all(
    [1, 2].map(async () => (await localContext(browser, baseURL!)).newPage()),
  );

  await openHere(ours, id, 'Juno');
  await openThere(theirs, id, 'Vesper');
  await drawnThere(theirs);

  await sayThere(theirs, '> a quote\nsee https://example.test/a and ||the end||');
  await say(ours, 'from here https://example.test/b ||secret||');

  const chat = lines(ours);

  await expect(chat.getByRole('link', { name: 'https://example.test/a' })).toHaveAttribute(
    'href',
    'https://example.test/a',
  );
  await expect(chat.getByTestId('chat-hidden')).toHaveText(['the end', 'secret']);
  await expect(chat.getByTestId('chat-hidden').first()).toHaveCSS('color', 'rgba(0, 0, 0, 0)');
  await chat.getByTestId('chat-hidden').first().hover();
  await expect(chat.getByTestId('chat-hidden').first()).not.toHaveCSS('color', 'rgba(0, 0, 0, 0)');
  expect(await chat.getByText('> a quote').evaluate(line => getComputedStyle(line).color)).not.toBe(
    await chat
      .getByText('see', { exact: false })
      .last()
      .evaluate(line => getComputedStyle(line).color),
  );
  await expect(theirs.getByRole('link', { name: 'https://example.test/b' })).toBeVisible();
  await expect(theirs.locator('.spoiler')).toHaveText(['the end', 'secret']);

  await ours.mouse.move(5, 5);
  await ours.screenshot({ path: join(shots, 'chat-rejiggie.png') });
  await theirs.screenshot({ path: join(shots, 'chat-reaggie.png') });
});

test('commands of the chat do here what they do there', async ({ browser, baseURL }) => {
  test.setTimeout(120_000);

  const { id, secret } = await makeRoom();
  const [ours, theirs] = await Promise.all(
    [1, 2].map(async () => (await localContext(browser, baseURL!)).newPage()),
  );

  await openHere(ours, id, 'Juno', secret);
  await openThere(theirs, id, 'Vesper');
  await drawnThere(theirs);

  await say(ours, '/s only for who is here');
  await expect(theirs.getByText('only for who is here')).toBeVisible();
  await sayThere(theirs, '/s and from there');

  for (const [text, name] of [
    ['only for who is here', 'Juno'],
    ['and from there', 'Vesper'],
  ]) {
    const line = lines(ours).locator('li', { hasText: text });
    const ghost = line.getByTestId('chat-unsaved');

    await expect(line).toContainText(name);
    await expect(line).not.toContainText('🔕');
    await expect(line).toHaveCSS('outline-style', 'dashed');
    await expect(line).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(ghost).toHaveAccessibleName('Not saved');

    const [whole, sign] = [(await line.boundingBox())!, (await ghost.boundingBox())!];

    expect(sign.x).toBeGreaterThan(whole.x + whole.width / 2);
  }

  await say(ours, '/whisper Vesper;between us');
  await expect(theirs.getByText('between us')).toBeVisible();
  await sayThere(theirs, '/whisper Juno;and back');
  await ours.getByRole('button', { name: 'Whispers', exact: true }).click();
  await expect(ours.getByRole('dialog', { name: 'Whispers' })).toContainText('and back');

  await say(ours, 'stays in the room');
  await expect(lines(ours)).toContainText('stays in the room');
  await say(ours, '/clear');
  await expect(lines(ours)).not.toContainText('stays in the room');
  await expect(lines(ours)).not.toContainText('only for who is here');
  await expect(theirs.getByText('stays in the room')).toBeVisible();

  await say(ours, 'after it');
  await expect(lines(ours)).toContainText('after it');
});

test('deleting all of one player leaves the lines of a namesake from before this page came in', async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(90_000);

  const { id, secret } = await makeRoom();

  await joinPieces(id, 'Anonymous', 1, '10.252.1.1', ['rubbish one', 'rubbish two']);
  await joinPieces(id, 'Anonymous', 1, '10.252.2.1', ['something nice']);

  const page = await (await localContext(browser, baseURL!)).newPage();

  await openHere(page, id, 'Juno', secret);

  const rubbish = lines(page).locator('li', { hasText: 'rubbish one' });

  await expect(lines(page)).toContainText('something nice');
  await rubbish.hover();
  await rubbish.getByRole('button', { name: 'Delete this message' }).click();
  await page.getByRole('button', { name: 'Delete all messages from Anonymous' }).click();

  await expect(lines(page)).not.toContainText('rubbish');
  await expect(lines(page)).toContainText('something nice');
});

test('a name in the chat is a button only while that player is here to whisper to', async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(120_000);

  const { id } = await makeRoom();
  const [other, ours] = await Promise.all(
    [1, 2].map(async () => (await localContext(browser, baseURL!)).newPage()),
  );
  const line = (text: string) => lines(ours).locator('li', { hasText: text });
  const name = (text: string) => line(text).getByRole('button', { name: 'Vesper', exact: true });

  await openHere(other, id, 'Vesper');
  await say(other, 'said before');
  await openHere(ours, id, 'Juno');
  await say(other, 'said now');

  await expect(name('said now')).toHaveCount(1);
  await expect(line('said before')).toContainText('Vesper');
  await expect(name('said before')).toHaveCount(0);
  await line('said before').getByText('Vesper', { exact: true }).click();
  await expect(ours.getByRole('dialog', { name: 'Whispers' })).toHaveCount(0);

  await other.context().close();
  await expect(name('said now')).toHaveCount(0, { timeout: 20_000 });
});

test('a silenced player of jiggie.fun is left out, also after a reload', async ({ browser, baseURL }) => {
  test.setTimeout(120_000);

  const { id } = await makeRoom();
  const [ours, other, third] = await Promise.all(
    [1, 2, 3].map(async () => (await localContext(browser, baseURL!)).newPage()),
  );

  await openHere(ours, id, 'Juno');
  await openHere(other, id, 'Vesper');
  await openHere(third, id, 'Amber');

  const theirs = ours.locator('rejiggie-roster li').filter({ hasText: 'Vesper' });

  await say(other, 'before the silence');
  await expect(lines(ours)).toContainText('before the silence');
  await theirs.getByRole('button', { name: 'Vesper', exact: true }).click();
  await ours.getByRole('button', { name: 'Silence', exact: true }).click();
  await expect(theirs.getByRole('img', { name: 'Silenced' })).toBeVisible();
  await expect(lines(ours)).not.toContainText('before the silence');

  await ours.reload();
  await expect(theirs.getByRole('img', { name: 'Silenced' })).toBeVisible({ timeout: 20_000 });
  await say(other, 'after the reload');
  await expect(lines(third)).toContainText('after the reload');

  await expect(lines(ours)).not.toContainText('after the reload');

  await other.locator('rejiggie-roster').getByRole('button', { name: 'Juno', exact: true }).click();
  await other.getByRole('button', { name: 'Whisper', exact: true }).click();
  await other.getByRole('textbox', { name: 'Whisper message' }).fill('psst');
  await other.keyboard.press('Enter');
  await expect(other.getByRole('dialog', { name: 'Whispers' })).toContainText('psst');
  await expect(ours.getByRole('button', { name: 'Whispers', exact: true })).toHaveCount(0);
});

test('commands named in a note, a long message and a whisper do not run', async ({ browser, baseURL }) => {
  test.setTimeout(120_000);

  const { id, secret } = await makeRoom();
  const [ours, other] = await Promise.all(
    [1, 2].map(async () => (await localContext(browser, baseURL!)).newPage()),
  );

  await openHere(ours, id, 'Juno', secret);
  await openHere(other, id, 'Vesper');

  await drawNote(ours, 'Never type /del here');
  await expect(other.getByTestId('board-note')).toContainText('Never type');

  const field = ours.getByRole('textbox', { name: 'Message', exact: true });
  const long = `${'word '.repeat(59)}/del deletes the room`;

  await field.pressSequentially(long);
  await expect(field).toHaveValue(long.slice(0, 300));
  await ours.keyboard.press('Enter');
  await expect(lines(other)).toContainText('word /del');
  await expect(lines(other)).not.toContainText('deletes');

  await say(other, 'here I am');
  await lines(ours).getByRole('button', { name: 'Vesper' }).click();
  await ours
    .getByRole('dialog', { name: 'Whispers' })
    .getByRole('textbox', { name: 'Whisper message' })
    .fill('type /lock');
  await ours.keyboard.press('Enter');
  await other.getByRole('button', { name: 'Whispers', exact: true }).click();
  await expect(other.getByRole('dialog', { name: 'Whispers' })).toContainText('type /lock');
  await expect(lines(other)).not.toContainText('locked');
  await expect(other.getByText('This room was deleted')).toHaveCount(0);
});
