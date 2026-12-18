import { expect, test } from './setup';
import { expectNoDocumentOverflow } from './utils/mobile-overflow';
import { waitForHydration } from './utils/smoke-test-utils';

/**
 * Both widths show the approved release reel with a centered primary action
 * and a labelled provider list, without horizontal overflow.
 */

const RELEASE_FIXTURE_ROUTE = '/jovie-screen-fixture/screen-cert-release';

const VIEWPORTS = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'desktop', width: 1440, height: 900 },
] as const;

test.use({ colorScheme: 'dark', storageState: { cookies: [], origins: [] } });

test.describe('release listening surface uses the approved reel', () => {
  for (const viewport of VIEWPORTS) {
    test(`${viewport.name}: one centered action in a labelled provider reel`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize({
        width: viewport.width,
        height: viewport.height,
      });
      await page.route('**/api/profile/view', route =>
        route.fulfill({ status: 200, body: '{}' })
      );
      await page.route('**/api/audience/visit', route =>
        route.fulfill({ status: 200, body: '{}' })
      );
      await page.route('**/api/track', route =>
        route.fulfill({ status: 200, body: '{}' })
      );

      const response = await page.goto(RELEASE_FIXTURE_ROUTE, {
        waitUntil: 'domcontentloaded',
        timeout: 60_000,
      });
      expect(response?.status()).toBe(200);
      await waitForHydration(page);

      const dial = page
        .getByTestId('action-dial')
        .filter({ has: page.getByTestId('action-dial-listbox') });
      const reel = dial.getByRole('listbox', {
        name: 'Choose a streaming service',
      });
      const action = dial.getByRole('link', { name: /^Stream Now with / });
      await expect(reel).toBeVisible();
      await expect(reel).toHaveAccessibleDescription(
        'Swipe or use the arrow keys to switch.'
      );
      await expect(action).toHaveCount(1);
      await expect(dial.getByTestId('action-dial-selection')).toHaveCount(0);
      const [reelBox, actionBox] = await Promise.all([
        reel.boundingBox(),
        action.boundingBox(),
      ]);
      if (!reelBox || !actionBox)
        throw new Error('Missing release reel geometry');
      expect(
        Math.abs(
          actionBox.y + actionBox.height / 2 - (reelBox.y + reelBox.height / 2)
        )
      ).toBeLessThanOrEqual(1);

      await expectNoDocumentOverflow(
        page,
        testInfo,
        `release-listening-${viewport.name}`
      );
    });
  }
});
