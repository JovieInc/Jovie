import { neon } from '@neondatabase/serverless';
import { expect } from '@playwright/test';
import { APP_ROUTES } from '@/constants/routes';
import {
  certStep,
  certStepBlocked,
  recordCertCapabilities,
} from '../utils/prod-cert-steps';
import type { GoldenPathBillingContext } from './golden-path-billing';
import { prepareCertifiedCheckout } from './golden-path-checkout-fixture';
import { readMoneyUser } from './golden-path-money-user';
import { expectFreeTasksGate } from './golden-path-tasks-gate';
import { expectHostedCardDecline, submitCardPayment } from './hosted-checkout';
import { readOriginalCheckoutDecline } from './original-checkout-proof';
import {
  expireRunOwnedTestCheckoutSession,
  getBillingStatus,
  TEST_CARD_DECLINE,
} from './stripe-helpers';

export const CONTROL_CHECKS = {
  checkout: [
    'cone-checkout-cancel-truthful',
    'cone-checkout-failure-truthful',
    'checkout-controls-reset-readback',
  ],
} as const;
recordCertCapabilities(CONTROL_CHECKS);

export async function completeCertifiedCheckoutControls(
  context: GoldenPathBillingContext
) {
  const { page, appUserId } = context;
  let fixture: Awaited<ReturnType<typeof prepareCertifiedCheckout>> | null =
    null;
  const errors: unknown[] = [];
  try {
    const checkout = await prepareCertifiedCheckout(context);
    fixture = checkout;
    const { origin, stripeClient } = checkout;
    await expectFreeTasksGate(page, origin);

    try {
      await certStep('checkout', 'cone-checkout-cancel-truthful', async () => {
        const cancel = await checkout.create('cancel');
        await page.goto(cancel.url);
        await page.goto(cancel.cancelUrl);
        expect(new URL(page.url()).origin).toBe(origin);
        await expireRunOwnedTestCheckoutSession(
          stripeClient,
          cancel.sessionId,
          appUserId
        );
        expect(await getBillingStatus(page)).toMatchObject({
          isPro: false,
          plan: 'free',
        });
        await expect(page.getByTestId('checkout-success-status')).toHaveCount(
          0
        );
        await expectFreeTasksGate(page, origin);
      });
    } catch (error) {
      errors.push(error);
    }

    try {
      await certStep('checkout', 'cone-checkout-failure-truthful', async () => {
        // Start from the pinned app even if the cancellation left the browser on Stripe.
        await page.goto(`${origin}${APP_ROUTES.TASKS}`);
        const decline = await checkout.create('decline');
        await page.goto(decline.url);
        await submitCardPayment(page, TEST_CARD_DECLINE);
        await expectHostedCardDecline(page, () =>
          readOriginalCheckoutDecline(stripeClient, decline.session)
        );
        const original = await stripeClient.checkout.sessions.retrieve(
          decline.sessionId
        );
        expect(original).toMatchObject({
          status: 'open',
          payment_status: 'unpaid',
          subscription: null,
        });
        const sql = neon(context.databaseUrl);
        expect(await readMoneyUser(sql, appUserId)).toMatchObject({
          isPro: false,
          plan: 'free',
        });
        await expectFreeTasksGate(page, origin);
      });
    } catch (error) {
      errors.push(error);
    }
  } catch (error) {
    errors.push(error);
    for (const id of [
      'cone-checkout-cancel-truthful',
      'cone-checkout-failure-truthful',
    ]) {
      certStepBlocked('checkout', id, String(error).split('\n')[0]);
    }
  } finally {
    try {
      await certStep(
        'checkout',
        'checkout-controls-reset-readback',
        async () => {
          await fixture?.resetStripe();
        }
      );
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length)
    throw new AggregateError(
      errors,
      'Hosted Checkout controls or cleanup failed'
    );
}
