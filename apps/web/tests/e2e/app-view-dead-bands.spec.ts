/**
 * App views have no empty layout gaps.
 *
 * The releases view kept a hidden import banner's slot open for every
 * artist, so a blank band of about 70px sat between the toolbar and the
 * first release row (2026-11-29). It shipped through pixel baselines and
 * DOM checks, and reached the homepage's product captures. This spec reads
 * every visible text, media and control box inside a view and fails on any
 * empty strip taller than APP_VIEW_DEAD_BAND_LIMIT_PX above or between them.
 *
 * Add a view to VIEWS when it gets its own escape, or when a view is new.
 *
 * Run:
 *   E2E_USE_TEST_AUTH_BYPASS=1 pnpm --filter @jovie/web exec playwright test tests/e2e/app-view-dead-bands.spec.ts --config=playwright.config.noauth.ts --project=chromium
 */

import { expect, type Page, test } from '@playwright/test';
import { APP_ROUTES } from '@/constants/routes';
import { setTestAuthBypassSession } from '../helpers/auth';
import {
  APP_VIEW_DEAD_BAND_LIMIT_PX,
  findDeadBands,
  readContentSpans,
} from './utils/layout-dead-band';

test.use({
  storageState: { cookies: [], origins: [] },
  viewport: { width: 1440, height: 900 },
});

// A runner without the persona bypass must fail loudly instead of skipping,
// because a skipped gate reads as green.
test.beforeAll(() => {
  if (process.env.E2E_USE_TEST_AUTH_BYPASS !== '1') {
    throw new Error(
      'app-view-dead-bands needs E2E_USE_TEST_AUTH_BYPASS=1 and a database'
    );
  }
});

const ROUTE_TIMEOUT_MS = 30_000;
const RELEASES_MATRIX = '[data-testid="releases-matrix"]';

interface AppView {
  readonly name: string;
  readonly root: string;
  readonly open: (page: Page) => Promise<void>;
}

const VIEWS: readonly AppView[] = [
  {
    name: 'releases view (demo)',
    root: RELEASES_MATRIX,
    open: async page => {
      await page.goto('/demo', { waitUntil: 'load' });
    },
  },
  {
    name: 'releases view (signed in)',
    root: RELEASES_MATRIX,
    open: async page => {
      const target = `${APP_ROUTES.LIBRARY}?view=releases`;
      await setTestAuthBypassSession(page, 'creator-ready');
      await page.goto(
        `/api/dev/test-auth/enter?persona=creator-ready&redirect=${encodeURIComponent(target)}`,
        { waitUntil: 'load' }
      );
      await expect(page).toHaveURL(/\/app\/library\?view=releases/, {
        timeout: ROUTE_TIMEOUT_MS,
      });
    },
  },
];

for (const view of VIEWS) {
  test(`${view.name} has no empty band above or between its content`, async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000);
    await view.open(page);
    const root = page.locator(view.root).first();
    await expect(root).toBeVisible({ timeout: ROUTE_TIMEOUT_MS });
    await page
      .waitForLoadState('networkidle', { timeout: 10_000 })
      .catch(() => undefined);

    const { frame, spans } = await readContentSpans(page, view.root);
    await testInfo.attach(`${view.name}.png`, {
      body: await page.screenshot(),
      contentType: 'image/png',
    });

    expect(spans.length, 'the view painted no visible content').toBeGreaterThan(
      0
    );
    const bands = findDeadBands(spans, frame, APP_VIEW_DEAD_BAND_LIMIT_PX);
    expect(
      bands,
      `empty bands taller than ${APP_VIEW_DEAD_BAND_LIMIT_PX}px in ${view.name}: ${JSON.stringify(bands)}`
    ).toEqual([]);
  });
}
