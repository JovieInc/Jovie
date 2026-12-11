import { expect, test } from './setup';
import { expectNoDocumentOverflow } from './utils/mobile-overflow';
import { waitForHydration } from './utils/smoke-test-utils';

/**
 * The released smart-link page renders its listening choice through the shared
 * provider slot wheel: one primary action over a labelled listbox, never the
 * docked row with a swipe hint (TIM-191). Both widths must show the same dial
 * without horizontal overflow.
 */

const RELEASE_FIXTURE_ROUTE = '/jovie-screen-fixture/screen-cert-release';

const VIEWPORTS = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'desktop', width: 1440, height: 900 },
] as const;

test.use({ storageState: { cookies: [], origins: [] } });

test.describe('release listening surface uses the shared provider wheel', () => {
  for (const viewport of VIEWPORTS) {
    test(`${viewport.name}: one action over a labelled provider list`, async ({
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
      await expect(dial).toHaveAttribute('data-action-dial-layout', 'picker');
      await expect(
        page.getByRole('listbox', { name: 'Choose a streaming service' })
      ).toBeVisible();
      await expect(
        page.getByRole('link', { name: /^Stream Now with / })
      ).toHaveCount(1);

      // The replaced docked row: no swipe coach, no detached preference caption.
      await expect(page.getByText('Swipe to switch.')).toHaveCount(0);

      await expectNoDocumentOverflow(
        page,
        testInfo,
        `release-listening-${viewport.name}`
      );
    });
  }
});
