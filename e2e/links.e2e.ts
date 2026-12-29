import { expect, test } from '@playwright/test';
import { newContext } from '../tools/shared/context';

test('a click on a mail link stays in the browser', async ({ browser }) => {
  const context = await newContext(browser);
  const page = await context.newPage();

  await page.goto('./');

  const held = await page.evaluate(() =>
    ['mailto:juno@example.com', 'tel:123', 'https://example.com/'].flatMap(address =>
      ['click', 'auxclick'].map(kind => {
        const link = document.createElement('a');
        const words = document.createElement('span');
        let isHeld: boolean | undefined;

        link.href = address;
        // Nothing opens here even when the guard fails: this comes after it, and stops what is left.
        link.addEventListener(kind, event => {
          isHeld = event.defaultPrevented;
          event.preventDefault();
        });
        link.append(words);
        document.body.append(link);
        words.dispatchEvent(new MouseEvent(kind, { bubbles: true, cancelable: true, composed: true }));
        link.remove();

        return isHeld;
      }),
    ),
  );

  expect(held).toEqual([true, true, true, true, false, false]);
  await context.close();
});
