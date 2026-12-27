import { randomUUID } from 'node:crypto';
import { test as base } from '@playwright/test';
import { DEFAULT_DEV_TEST_AUTH_EMAILS } from '@/lib/auth/dev-test-auth-identity';
import { setTestAuthBypassSession } from '../../helpers/auth';
import { ensureUserIsFree } from './ensure-user-is-free';
import { checkoutOrigin, payLocalCheckout } from './hosted-checkout-emulator';
import {
  createCheckoutSession,
  getRequiredStripeTestContext,
  interceptTrackingRoutes,
} from './stripe-helpers';

// Use a different persona from both claim flows. Always release the grant,
// including when a viewport assertion fails.
export const test = base.extend<{ paidSessionId: string }>({
  paidSessionId: async ({ page }, runTest) => {
    if (!checkoutOrigin()) {
      await runTest('');
      return;
    }
    const email = DEFAULT_DEV_TEST_AUTH_EMAILS['creator-heavy'];
    const { stripeClient, priceId } = await getRequiredStripeTestContext();
    await interceptTrackingRoutes(page);
    await setTestAuthBypassSession(page, 'creator-heavy');
    await ensureUserIsFree(page, stripeClient, email);
    try {
      await page.goto('/billing', { waitUntil: 'domcontentloaded' });
      // These purchases share a buyer and can land in one idempotency bucket.
      const { sessionId, url } = await createCheckoutSession(page, priceId, {
        runId: randomUUID(),
      });
      await payLocalCheckout(page, stripeClient, sessionId, url);
      await runTest(sessionId);
    } finally {
      await ensureUserIsFree(page, stripeClient, email);
    }
  },
});
