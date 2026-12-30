import { expect, type Page } from '@playwright/test';
import { APP_ROUTES } from '@/constants/routes';
import { NAVIGATION_TELEMETRY_ENDPOINT } from '@/lib/tracking/navigation-telemetry-contract';
import {
  navigationTelemetryBatchSchema,
  navigationTelemetryPayloadSchema,
} from '@/lib/tracking/navigation-telemetry-schema';
import { expectAppMain } from './golden-path-app-main';

// Match the production endpoint's byte limit without importing server code.
const MAX_NAVIGATION_BODY_BYTES = 8192;

/**
 * Golden Path exercises real auth, claim, catalog and billing. Its isolated
 * server deliberately has no Redis aggregate sink; disposable navigation
 * telemetry uses the production payload contract here instead. Production
 * store failures and browser console errors keep their normal behavior.
 */
export async function interceptGoldenPathTrackingCalls(page: Page) {
  let acceptedNavigationPosts = 0;
  await page.route('**/api/profile/view', route =>
    route.fulfill({ status: 200, body: '{}' })
  );
  await page.route('**/api/audience/visit', route =>
    route.fulfill({ status: 200, body: '{}' })
  );
  await page.route('**/api/track', route =>
    route.fulfill({ status: 200, body: '{}' })
  );
  await page.route(
    url => url.pathname === NAVIGATION_TELEMETRY_ENDPOINT,
    async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (
        request.method() !== 'POST' ||
        !['http:', 'https:'].includes(url.protocol) ||
        url.origin !== new URL(page.url()).origin ||
        url.username ||
        url.password ||
        url.search ||
        url.hash
      ) {
        await route.fallback();
        return;
      }

      const rawBody = request.postDataBuffer();
      if (!rawBody || rawBody.byteLength > MAX_NAVIGATION_BODY_BYTES) {
        throw new Error(
          'Golden Path navigation telemetry body is missing or too large'
        );
      }
      let payload: unknown;
      try {
        payload = JSON.parse(rawBody.toString('utf8'));
      } catch {
        throw new Error('Golden Path navigation telemetry body must be JSON');
      }
      if (
        !navigationTelemetryBatchSchema.safeParse(payload).success &&
        !navigationTelemetryPayloadSchema.safeParse(payload).success
      ) {
        // Do not include rejected content or schema excerpts in test artifacts.
        throw new Error(
          'Golden Path navigation telemetry violates the production payload contract'
        );
      }
      await route.fulfill({ status: 204, body: '' });
      acceptedNavigationPosts += 1;
    }
  );
  return { getAcceptedNavigationPostCount: () => acceptedNavigationPosts };
}

// A Preview browser can leave the dashboard before its navigation effect
// mounts. Retry that read-only visit once, before creating any Stripe session.
export async function requireCheckoutNavigation(
  waitForPosts: () => Promise<number>,
  revisit: () => Promise<void>,
  block: (reason: string) => void
) {
  if ((await waitForPosts()) > 0) return;
  console.warn(
    '[golden-path] No validated navigation POST. Retrying the dashboard once before TEST Checkout.'
  );
  try {
    await revisit();
  } catch (error) {
    block(
      'No validated navigation POST before TEST Checkout. Dashboard retry failed.'
    );
    throw error;
  }
  if ((await waitForPosts()) > 0) return;
  const reason =
    'No validated navigation POST before TEST Checkout after one dashboard retry.';
  block(reason);
  throw new Error(reason);
}

export async function revisitCheckoutDashboard(page: Page, origin: string) {
  const target = new URL(APP_ROUTES.CHAT, origin);
  const response = await page.goto(target.href, {
    waitUntil: 'domcontentloaded',
    timeout: 30_000,
  });
  expect(response?.ok()).toBe(true);
  await expectAppMain(page);
  const landed = new URL(page.url());
  expect(landed.origin).toBe(target.origin);
  expect(landed.pathname).toBe(target.pathname);
}
