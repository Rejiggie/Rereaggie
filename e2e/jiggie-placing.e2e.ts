import { Browser, Page, expect, test } from '@playwright/test';
import {
  addresses,
  closeAll,
  isLocal,
  joinPieces,
  localContext,
  makeRoom,
  openHere,
  reaggie,
} from './jiggie-server';

test.skip(!reaggie || !isLocal, 'needs a local jiggie.fun server (REAGGIE_LOCAL)');
test.afterEach(({ browser }) => closeAll(browser));

const middle = { x: 640, y: 420 };

const shop = (page: Page) => page.getByRole('dialog', { name: 'Your points' });
const row = (page: Page, name: string) => shop(page).getByRole('button', { name });

async function openShop(page: Page) {
  await page.getByTestId('points-coin').click();
  await expect(shop(page)).toBeVisible();
}

async function press(page: Page, name: string) {
  await openShop(page);
  await row(page, name).click();
  await expect(row(page, name)).toBeHidden();
}

const isPainted = (page: Page, layer: 'bugs' | 'figures') =>
  page.evaluate(selector => {
    const canvas = document.querySelector<HTMLCanvasElement>(`rejiggie-${selector} canvas`);

    return (
      !!canvas?.width &&
      canvas
        .getContext('2d')!
        .getImageData(0, 0, canvas.width, canvas.height)
        .data.some((value, at) => at % 4 === 3 && value > 0)
    );
  }, layer);

async function twoPlayers(browser: Browser, own: string, joined: number) {
  const { id } = await makeRoom({ juke: 'yes' });
  const contexts = [await localContext(browser, own), await localContext(browser, own)];
  const [first, second] = await Promise.all(contexts.map(context => context.newPage()));

  await joinPieces(id, 'Milo', joined, addresses.get(contexts[0])!);
  await openHere(first, id, 'Juno');
  await openHere(second, id, 'Vesper');

  return { first, second };
}

test('a chuu and a lick are bought in the window of the coin, and the other player sees them', async ({
  browser,
  baseURL,
}) => {
  const { first, second } = await twoPlayers(browser, baseURL!, 23);

  for (const name of ['Chuu', 'Lick']) {
    await press(first, name);
    await first.mouse.move(middle.x, middle.y);
    await expect.poll(() => isPainted(first, 'figures')).toBe(true);
    await first.mouse.click(middle.x, middle.y);
    await expect(first.getByTestId('placing')).toHaveCount(0);
    await expect.poll(() => isPainted(second, 'figures')).toBe(true);
    await expect.poll(() => isPainted(second, 'figures'), { timeout: 20_000 }).toBe(false);
  }

  await openShop(first);

  for (const name of ['30 large bugs', 'Chuu', 'Lick']) {
    await expect(row(first, name)).toHaveAttribute('aria-disabled', 'true');
    await expect(row(first, name)).toContainText('10');
  }
});

test('large bugs are bought in the window of the coin, and the other player sees them', async ({
  browser,
  baseURL,
}) => {
  const { first, second } = await twoPlayers(browser, baseURL!, 15);
  const placing = first.getByTestId('placing');

  await press(first, '30 large bugs');
  await expect(placing).toBeVisible();
  await openShop(first);
  await expect(row(first, '30 large bugs')).toHaveAttribute('aria-pressed', 'true');
  await row(first, '30 large bugs').click();
  await expect(placing).toHaveCount(0);

  await expect(row(first, '30 large bugs')).toBeHidden();
  await press(first, '30 large bugs');
  await first.keyboard.press('Escape');
  await expect(placing).toHaveCount(0);

  await press(first, '30 large bugs');
  await first.mouse.click(middle.x, middle.y);
  await expect.poll(() => isPainted(second, 'bugs')).toBe(true);
});

test('a room without a jukebox has no coin to buy them with, and no rows in the actions', async ({
  browser,
  baseURL,
}) => {
  const { id } = await makeRoom();
  const page = await (await localContext(browser, baseURL!)).newPage();

  await openHere(page, id, 'Juno');
  await page.getByRole('button', { name: 'Actions', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Actions' })).toBeVisible();

  for (const name of ['30 large bugs', 'Chuu', 'Lick'])
    await expect(page.getByRole('button', { name })).toHaveCount(0);

  await expect(page.getByTestId('points-coin')).toHaveCount(0);
});
