import { SIGNUP_ARTIST_NAME_KEY } from '@/lib/auth/signup-claim-storage';
import { expect, test } from './setup';

test.use({ storageState: { cookies: [], origins: [] } });

for (const width of [390, 1440]) {
  test.describe(`public entry at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } });

    test('retired picker forwards the claim to start permanently', async ({
      page,
    }) => {
      const response = await page.goto('/artist-selection?handle=testartist');
      const redirect = await response?.request().redirectedFrom()?.response();
      expect(redirect?.status()).toBe(308);
      await expect(page).toHaveURL(/\/start\?handle=testartist$/);
    });

    test('empty playlist index renders the public 404', async ({ page }) => {
      const response = await page.goto('/playlists');
      expect(response?.status()).toBe(404);
      await expect(page.locator('body')).toContainText(
        /not found|could not be found|can't find that page/i
      );
      await expect(page.locator('body')).not.toContainText(
        'No playlists published yet'
      );
      await expect(page.locator('footer a[href="/playlists"]')).toHaveCount(0);
    });

    test('account retry makes a fresh request with the saved claim intact', async ({
      page,
    }) => {
      const claim = JSON.stringify({ value: 'Test Artist', ts: Date.now() });
      await page.goto('/error/user-creation-failed');
      await page.evaluate(
        ([key, value]) => sessionStorage.setItem(key, value),
        [SIGNUP_ARTIST_NAME_KEY, claim]
      );
      await expect(
        page.getByRole('heading', { name: "Your account isn't ready" })
      ).toBeVisible();
      await expect(page.getByText('Nothing you typed is lost')).toBeVisible();
      await expect(page.locator('main')).not.toContainText(
        /USER_CREATION_FAILED|error code/i
      );
      await expect(
        page.getByRole('link', { name: 'Get Help' })
      ).toHaveAttribute('href', 'mailto:support@jov.ie');
      await page.route('**/app', route =>
        route.fulfill({ contentType: 'text/html', body: '<main>Retry</main>' })
      );
      const retry = page.getByRole('link', { name: 'Try Again' });
      await expect(retry).toBeInViewport();
      await expect(retry).toHaveCSS('background-color', 'rgb(255, 255, 255)');
      await retry.click();
      await expect(page.getByText('Retry', { exact: true })).toBeVisible();
      expect(
        await page.evaluate(
          key => sessionStorage.getItem(key),
          SIGNUP_ARTIST_NAME_KEY
        )
      ).toBe(claim);
    });
  });
}
