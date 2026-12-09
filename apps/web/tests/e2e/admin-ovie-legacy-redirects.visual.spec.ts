import { expect, test } from '@playwright/test';
import { ADMIN_LEGACY_REDIRECT_MAP } from '@/constants/admin-legacy-redirects';
import { APP_ROUTES } from '@/constants/routes';
import { hasAdminCredentials, signInAsAdmin } from './utils/admin-test-utils';
import {
  SMOKE_TIMEOUTS,
  smokeNavigateWithRetry,
} from './utils/smoke-test-utils';

/**
 * Playwright visual evidence for server redirects introduced by the Ovie
 * reductive pass (legacy /app/ov/* stubs → canonical workspaces).
 *
 * Run:
 *   E2E_USE_TEST_AUTH_BYPASS=1 pnpm exec playwright test admin-ovie-legacy-redirects.visual --project=chromium
 */

const REDIRECT_CASES = [
  APP_ROUTES.ADMIN_CHAT,
  APP_ROUTES.ADMIN_FEATURES,
  APP_ROUTES.ADMIN_GROWTH_YC_METRICS,
  APP_ROUTES.ADMIN_OPS,
  APP_ROUTES.ADMIN_OUTBOUND,
] as const;

function pathnameAndSearch(url: string): string {
  const parsed = new URL(url);
  return `${parsed.pathname}${parsed.search}`;
}

test.describe('Ovie legacy admin redirects @visual', () => {
  test.beforeEach(async ({ page }) => {
    test.skip(
      !hasAdminCredentials() && process.env.E2E_USE_TEST_AUTH_BYPASS !== '1',
      'admin auth unavailable'
    );
    test.setTimeout(120_000);
    await signInAsAdmin(page);
  });

  for (const legacyPath of REDIRECT_CASES) {
    test(`${legacyPath} redirects to canonical destination`, async ({
      page,
    }) => {
      const expected = ADMIN_LEGACY_REDIRECT_MAP[legacyPath].href;
      await smokeNavigateWithRetry(page, legacyPath, {
        timeout: SMOKE_TIMEOUTS.NAVIGATION,
      });
      await expect
        .poll(() => pathnameAndSearch(page.url()), {
          timeout: SMOKE_TIMEOUTS.NAVIGATION,
        })
        .toBe(expected);
      await expect(page.locator('main').first()).toBeVisible({
        timeout: SMOKE_TIMEOUTS.VISIBILITY,
      });
    });
  }

  test('settings admin redirects to Ovie home', async ({ page }) => {
    await smokeNavigateWithRetry(page, APP_ROUTES.SETTINGS_ADMIN, {
      timeout: SMOKE_TIMEOUTS.NAVIGATION,
    });
    await expect(page).toHaveURL(new RegExp(`${APP_ROUTES.ADMIN_NOW}$`));
    await expect(page.locator('main').first()).toBeVisible({
      timeout: SMOKE_TIMEOUTS.VISIBILITY,
    });
  });

  test('Ovie home route paints signed-in shell', async ({ page }) => {
    await smokeNavigateWithRetry(page, APP_ROUTES.ADMIN_NOW, {
      timeout: SMOKE_TIMEOUTS.NAVIGATION,
    });
    await expect(page).toHaveURL(new RegExp(`${APP_ROUTES.ADMIN_NOW}$`));
    await expect(page.locator('main').first()).toBeVisible({
      timeout: SMOKE_TIMEOUTS.VISIBILITY,
    });
  });
});
