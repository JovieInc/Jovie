import { expect, test } from '@playwright/test';
import { MENUS, REGION, verifyMenu } from './menu-family';

test.describe('menu family', () => {
  for (const { story, opener } of MENUS) {
    test(`${story} open`, async ({ page }) => {
      await verifyMenu(page, story, opener, () =>
        expect(page).toHaveScreenshot(`${story}.png`, { clip: REGION })
      );
    });
  }
});
