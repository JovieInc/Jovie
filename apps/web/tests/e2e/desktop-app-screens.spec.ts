/**
 * Desktop app screens at the two laptop widths the alignment pass targets
 * (JOV-12411): 1512 (MacBook Pro 14") and 1440. Signed in as the seeded
 * creator persona, each main screen is captured whole so shell edges,
 * toolbar heights and drawer seams stay where the pass put them.
 *
 * Baselines live in `tests/e2e/__snapshots__/desktop-app-screens.spec.ts/`
 * and are refreshed by `.github/workflows/visual-regression.yml`.
 */

import { expect, type Page, test } from '@playwright/test';
import { APP_ROUTES } from '@/constants/routes';
import { ensureSignedInUser } from '../helpers/auth';
import {
  smokeNavigateWithRetry,
  waitForHydration,
} from './utils/smoke-test-utils';
import { expectCaptureReady } from './utils/visual-capture-ready';

const VIEWPORTS = [
  { name: '1512', width: 1512, height: 944 },
  { name: '1440', width: 1440, height: 900 },
] as const;

const SCREENS = [
  { name: 'chat', path: APP_ROUTES.CHAT },
  { name: 'releases', path: APP_ROUTES.RELEASES },
  { name: 'audience', path: APP_ROUTES.CONTACTS_AUDIENCE },
  { name: 'library', path: APP_ROUTES.LIBRARY },
  { name: 'tasks', path: APP_ROUTES.TASKS },
  { name: 'settings', path: APP_ROUTES.SETTINGS },
] as const;

const SCREENSHOT_OPTIONS = {
  animations: 'disabled',
  maxDiffPixelRatio: 0.03,
} as const;

async function openScreen(
  page: Page,
  path: string,
  viewport: (typeof VIEWPORTS)[number]
) {
  await page.setViewportSize({
    width: viewport.width,
    height: viewport.height,
  });
  await ensureSignedInUser(page);
  await smokeNavigateWithRetry(page, path, { timeout: 60_000 });
  await waitForHydration(page);
  await page
    .waitForLoadState('networkidle', { timeout: 15_000 })
    .catch(() => undefined);
}

test.describe('Desktop app screens at 1512 and 1440', () => {
  for (const viewport of VIEWPORTS) {
    for (const screen of SCREENS) {
      test(`${screen.name} at ${viewport.name}`, async ({ page }) => {
        test.setTimeout(120_000);
        await openScreen(page, screen.path, viewport);
        // An onboarding redirect would capture the same chat screen for every
        // route, so prove the screen under test is the one rendered.
        const expectedPath = screen.path.split('?')[0];
        expect(new URL(page.url()).pathname).toBe(expectedPath);
        const body = page.locator('body');
        await expectCaptureReady(body);
        await expect(page).toHaveScreenshot(
          `${screen.name}-${viewport.name}.png`,
          SCREENSHOT_OPTIONS
        );
      });
    }
  }
});
