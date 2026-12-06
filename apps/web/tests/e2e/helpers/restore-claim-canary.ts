import type { Page } from '@playwright/test';
import type Stripe from 'stripe';
import { PRODCERT_CLAIM_CANARY_EMAIL } from '@/lib/synthetic/prodcert-identities';
import { resetClaimCanary } from './canary-reset-client';
import { runCleanupPreservingPrimary } from './cleanup-preserving-primary';
import { ensureUserIsFree } from './ensure-user-is-free';
import { detachCustomerPaymentMethods } from './stripe-helpers';

/**
 * Return the fixed claim canary to its exact pre-claim state: subscription
 * canceled Stripe-side (with the persona orphan sweep so no provider-only
 * subscription survives the local reset), test payment methods detached,
 * then the canary-reset endpoint unclaims the reserved handle. Every step
 * runs even if an earlier one fails, and a cleanup failure never replaces
 * the walk's own error (JOV-16647).
 */
export async function restoreClaimCanary({
  page,
  stripeClient,
  origin,
  runTag,
  primaryError,
}: {
  page: Page;
  stripeClient: Stripe;
  origin: string;
  runTag: string;
  primaryError: unknown;
}): Promise<void> {
  const email = PRODCERT_CLAIM_CANARY_EMAIL;
  await runCleanupPreservingPrimary(primaryError, [
    [
      'release the canary subscription',
      () => ensureUserIsFree(page, stripeClient, email),
    ],
    [
      'detach test payment methods',
      () => detachCustomerPaymentMethods(stripeClient, email),
    ],
    [
      'reset the claim canary',
      () => resetClaimCanary({ request: page.request, origin, runTag }),
    ],
  ]);
}
