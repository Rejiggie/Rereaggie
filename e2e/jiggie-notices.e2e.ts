import { expect, test } from '@playwright/test';
import { closeAll, isLocal, localContext, makeRoom, openHere, testPicture } from './jiggie-server';

test.skip(!isLocal, 'Needs a local Reaggie server: set REAGGIE_LOCAL to its origin.');

test.afterEach(({ browser }) => closeAll(browser));

test('a room is reported once, with what is wrong and why', async ({ browser, baseURL }) => {
  const { id } = await makeRoom();
  const context = await localContext(browser, baseURL!);
  const page = await context.newPage();
  const reports: string[] = [];

  await context.route('**/report/**', route => {
    reports.push(route.request().url());

    return route.fulfill({ body: 'ok' });
  });
  await openHere(page, id, 'Juno');
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Report this room' }).click();

  const form = page.getByTestId('report-room');

  await expect(form.getByRole('link', { name: 'Read the rules' })).toHaveAttribute('href', '#/rules');
  await form.getByRole('combobox').click();
  await page.getByRole('option', { name: 'Griefing with scripts' }).click();
  await form.getByLabel('Reason').fill('it locks every piece');
  await form.locator('button[type=submit]').click();
  await expect(form).toBeHidden();

  expect(reports).toHaveLength(1);

  const sent = new URL(reports[0]);

  expect(sent.pathname).toContain(`/report/${id}`);
  expect(Buffer.from(sent.searchParams.get('reason')!, 'base64').toString('utf8')).toBe(
    '3405689018|it locks every piece',
  );

  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: 'Report this room' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
});

test('a warning is read before the rooms are, and a ban says when it ends', async ({ browser, baseURL }) => {
  const context = await localContext(browser, baseURL!);
  const page = await context.newPage();
  let answer: object = { offense: 'warned', reason: 'No scripts.', ban: false };

  await context.route('**/banned', route => route.fulfill({ json: answer }));
  await context.route('**/ack', route => {
    answer = {};

    return route.fulfill({ body: 'ok' });
  });
  await page.goto('./');

  const told = page.getByTestId('room-door');

  await expect(told).toContainText('No scripts.');
  await told.getByRole('button', { name: 'I understand' }).click();
  await expect(told).toHaveCount(0);

  answer = { offense: 'banned', reason: 'Scripts again.', ban: true, expiration: '7200 seconds' };
  await page.reload();
  await expect(told).toContainText('It ends in 2 hours.');
  await expect(told.getByRole('button')).toHaveCount(0);

  await page.evaluate(() => location.assign('#/account'));
  await expect(page.getByTestId('account-page')).toBeAttached();
  await expect(told).toContainText('It ends in 2 hours.');
});

test('an announcement can be hidden, and comes back when it changes', async ({ browser, baseURL }) => {
  const context = await localContext(browser, baseURL!);
  const page = await context.newPage();
  let time = 100;

  await context.route('**/stats', route =>
    route.fulfill({
      json: { announcement: '<b>Tea</b> at nine<script>bad()</script>', announcement_time: time },
    }),
  );
  await page.goto('./');

  const notice = page.getByTestId('site-announcement');

  await expect(notice).toContainText('Tea at nine');
  await expect(notice.locator('script')).toHaveCount(0);
  await notice.getByRole('button', { name: 'Hide' }).click();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Show the announcement' })).toBeVisible();
  await expect(notice).toHaveCount(0);

  time = 200;
  await page.reload();
  await expect(notice).toBeVisible();
});

test('a picture that jiggie.fun checks first shows its place, and says when it is refused', async ({
  browser,
  baseURL,
}) => {
  const context = await localContext(browser, baseURL!);
  const page = await context.newPage();

  await context.route('**/api/intent', route =>
    route.fulfill({ json: route.request().method() === 'POST' ? { ok: true, tracking: 'x' } : { id: 'i' } }),
  );
  await context.route('**/api/track/**', route =>
    route.fulfill({
      contentType: 'text/event-stream',
      body: 'data: {"type":"progress","reviews":[{"queue":3}]}\n\ndata: {"type":"rejected"}\n\n',
    }),
  );
  await page.goto('./#/#new');
  await page
    .locator('rejiggie-puzzle-picker input[type=file]')
    .setInputFiles({ name: 'lake.png', mimeType: 'image/png', buffer: testPicture() });
  await page.getByRole('switch', { name: 'Private' }).check();
  await page.getByRole('button', { name: 'Create room' }).click();
  await expect(page.getByText("jiggie.fun didn't accept one of your pictures.").first()).toBeVisible();
  await expect(page).toHaveURL(/#new$/);
});
