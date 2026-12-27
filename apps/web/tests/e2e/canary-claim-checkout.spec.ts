import { expect, type Page, test } from '@playwright/test';
import { APP_ROUTES } from '@/constants/routes';
import { PRO_PLAN_DISPLAY_NAME } from '@/lib/config/plan-prices';
import { PRODCERT_CLAIM_CANARY_EMAIL } from '@/lib/synthetic/prodcert-identities';
import { recordPlaywrightSensitiveValues } from '../helpers/vercel-preview';
import {
  assertCanaryResetSurfaceReady,
  CanaryResetRateLimitedError,
  ClaimCanaryNotProvisionedError,
  canaryResetConfigured,
  resetClaimCanary,
} from './helpers/canary-reset-client';
import { NO_PRIMARY_ERROR } from './helpers/cleanup-preserving-primary';
import { ensureUserIsFree } from './helpers/ensure-user-is-free';
import { requireCanaryCheckout } from './helpers/require-canary-checkout';
import { restoreClaimCanary } from './helpers/restore-claim-canary';
import { requireSignupPriceCheckout } from './helpers/signup-price';
import {
  createCheckoutSession,
  createSignedStripeWebhook,
  detachCustomerPaymentMethods,
  expireRunOwnedTestCheckoutSession,
  getBillingStatus,
  getRequiredStripeTestContext,
  materializeTestCheckoutCompletion,
  postStripeWebhook,
  vercelProtectionBypassHeaders,
} from './helpers/stripe-helpers';
import {
  certStep,
  certStepBlocked,
  recordCertCapabilities,
} from './utils/prod-cert-steps';
import {
  prepareProductionAuthEmailForm,
  waitForProductionOnboardingLanding,
} from './utils/production-auth-interaction';
import { waitForProductionAuthOtp } from './utils/production-auth-otp';

/**
 * Synthetic Stripe TEST-MODE webhook integration control (JOV-9826 / JOV-6920).
 *
 * This test creates a separate TEST subscription and signs a fabricated
 * completion event to exercise the webhook boundary. The original hosted
 * Checkout Session stays open. Its synthetic-control-* steps cannot satisfy
 * any paid-purchase, claim, or activation cone case. The real claim + hosted
 * purchase producer is golden-path.spec / golden-path-paid-checkout.ts.
 *
 * Test mode only: getRequiredStripeTestContext fails closed on a live key,
 * another account, or a price that is not the current offer's fixture. Missing Stripe
 * TEST custody records synthetic-control-* as blocked (never Playwright-skip soft-green).
 * No live charges; no real artist profile is ever touched.
 */

recordCertCapabilities({
  checkout: [
    'synthetic-control-checkout-success-truthful',
    'synthetic-control-checkout-cancel-truthful',
    'synthetic-control-checkout-failure-truthful',
    'synthetic-control-checkout-payment-is-authority',
    'synthetic-control-checkout-entitlement-agrees',
    'synthetic-control-checkout-retry-idempotent',
  ],
  onboarding: [
    'synthetic-control-activation-immediate-value',
    'synthetic-control-activation-visible-path',
    'synthetic-control-activation-no-dead-end',
    'synthetic-control-activation-continue-without-rescue',
  ],
});

/** Provision the missing claim canary once per environment via the real email-code flow. */
async function provisionClaimCanary(page: Page): Promise<void> {
  await page.goto(APP_ROUTES.SIGNIN, { waitUntil: 'domcontentloaded' });
  const { submitButton } = await prepareProductionAuthEmailForm(
    page,
    PRODCERT_CLAIM_CANARY_EMAIL
  );
  const requestedAtMs = Date.now();
  await submitButton.click();
  const codeInput = page
    .locator('form[data-auth-email-code-step="code"]')
    .first()
    .locator(
      '[data-testid="otp-autofill-input"], input[name="code"], input[autocomplete="one-time-code"], input[inputmode="numeric"]'
    )
    .first();
  await expect(codeInput).toBeVisible({ timeout: 15_000 });
  const code = await waitForProductionAuthOtp({
    email: PRODCERT_CLAIM_CANARY_EMAIL,
    startedAtMs: requestedAtMs,
  });
  const signedIn = page.waitForURL(
    url => !url.pathname.startsWith(APP_ROUTES.SIGNIN),
    { timeout: 30_000 }
  );
  recordPlaywrightSensitiveValues([code]);
  await codeInput.fill(code);
  await signedIn;
}

test.describe('Canary synthetic webhook control (Stripe test mode)', () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test.describe.configure({ mode: 'serial' });
  test.setTimeout(300_000);

  function runTag(): string {
    return process.env.GITHUB_RUN_ID
      ? `checkout-${process.env.GITHUB_RUN_ID}${process.env.GITHUB_RUN_ATTEMPT ?? '1'}`
      : `checkout-local${Date.now().toString(36)}`;
  }

  function requireOrigin(baseURL: string | undefined): string {
    if (!baseURL) throw new Error('This producer requires an exact baseURL');
    return baseURL;
  }

  test('reset → checkout fixture → synthetic webhook → entitlement control → reset', async ({
    page,
  }, testInfo) => {
    const origin = requireOrigin(testInfo.project.use.baseURL);
    const tag = runTag();

    const blockConeWalk = (detail: string) => {
      for (const id of [
        'synthetic-control-checkout-success-truthful',
        'synthetic-control-checkout-payment-is-authority',
        'synthetic-control-checkout-entitlement-agrees',
        'synthetic-control-checkout-retry-idempotent',
      ]) {
        certStepBlocked('checkout', id, detail);
      }
      for (const id of [
        'synthetic-control-activation-immediate-value',
        'synthetic-control-activation-visible-path',
        'synthetic-control-activation-no-dead-end',
        'synthetic-control-activation-continue-without-rescue',
      ]) {
        certStepBlocked('onboarding', id, detail);
      }
    };

    // Missing TEST custody is a failed control, never a skipped pass.
    let stripeClient: Awaited<
      ReturnType<typeof getRequiredStripeTestContext>
    >['stripeClient'];
    let priceId: string;
    try {
      ({ stripeClient, priceId } = await getRequiredStripeTestContext());
    } catch (error) {
      blockConeWalk(
        `Stripe TEST custody unavailable: ${String(error)} (need Preview – jovie STRIPE_SECRET_KEY/STRIPE_WEBHOOK_SECRET + the offer's test price)`
      );
      throw error;
    }

    // This control may only use the existing scoped canary reset.
    if (!canaryResetConfigured()) {
      blockConeWalk(
        'CRON_SECRET/SYNTHETIC_PASSAGE_KEY are not provided to this run (canary reset unconfigured)'
      );
      throw new Error(
        'Canary reset secrets (CRON_SECRET/SYNTHETIC_PASSAGE_KEY) are not provided to this run; the JOV-9826 checkout walk cannot run'
      );
    }

    // Fail fast with a named reason when the target surface cannot consume
    // canary passage tokens (no Redis → fail-closed 401 on every reset —
    // postdeploy run 45311864925). Still a visible red, never a skip.
    try {
      await assertCanaryResetSurfaceReady({ request: page.request, origin });
    } catch (error) {
      blockConeWalk(`Canary reset surface preflight failed: ${String(error)}`);
      throw error;
    }

    try {
      await resetClaimCanary({ request: page.request, origin, runTag: tag });
    } catch (error) {
      if (error instanceof CanaryResetRateLimitedError) {
        // Retrying cannot repair an exhausted hourly canary budget.
        blockConeWalk(
          'Canary reset budget exhausted (429): the hourly canary-walk passage-grant budget is shared across all runs and the reset budget is per run tag; retrying cannot help until the window clears'
        );
        throw error;
      }
      if (!(error instanceof ClaimCanaryNotProvisionedError)) throw error;
      // First run in this environment: the canary has no account yet.
      // Create it through the REAL email-code signup (the canary address is
      // admitted and its code is read from the auth table, exactly like the
      // per-run new user), then reset it into its pre-claim state. Durable:
      // no person ever has to sign this account up by hand.
      await provisionClaimCanary(page);
      await page.context().clearCookies();
      await resetClaimCanary({ request: page.request, origin, runTag: tag });
    }

    let primaryError: unknown = NO_PRIMARY_ERROR;
    try {
      // Real production sign-in as the fixed claim-walk canary (fresh OTP).
      await page.goto(APP_ROUTES.SIGNIN, { waitUntil: 'domcontentloaded' });
      const { submitButton } = await prepareProductionAuthEmailForm(
        page,
        PRODCERT_CLAIM_CANARY_EMAIL
      );
      const otpRequestedAtMs = Date.now();
      await submitButton.click();
      const verificationCode = await waitForProductionAuthOtp({
        email: PRODCERT_CLAIM_CANARY_EMAIL,
        startedAtMs: otpRequestedAtMs,
      });
      const codeInput = page
        .locator('form[data-auth-email-code-step="code"]')
        .first()
        .locator(
          '[data-testid="otp-autofill-input"], input[name="code"], input[autocomplete="one-time-code"], input[inputmode="numeric"]'
        )
        .first();
      await expect(codeInput).toBeVisible({ timeout: 10_000 });
      const authenticatedRedirect = page.waitForURL(
        url => url.pathname.startsWith('/app'),
        { timeout: 30_000 }
      );
      recordPlaywrightSensitiveValues([verificationCode]);
      await codeInput.fill(verificationCode);
      await authenticatedRedirect;
      // The scoped reset leaves this identity without a claimed profile.
      // /app can paint useful fallback text before its streamed /start redirect
      // completes; wait for the canonical landing before another navigation.
      await waitForProductionOnboardingLanding(page, origin);

      // Restore the fixed TEST account before the synthetic control.
      await ensureUserIsFree(page, stripeClient, PRODCERT_CLAIM_CANARY_EMAIL);
      await detachCustomerPaymentMethods(
        stripeClient,
        PRODCERT_CLAIM_CANARY_EMAIL
      );

      // Claim start captures Pro intent and the claim-flow marker.
      await certStep(
        'checkout',
        'synthetic-control-checkout-launches-owned-context',
        async () => {
          // Use the live page origin (often jov.ie after OTP), not Playwright
          // baseURL pinned to the protected exact deployment URL.
          const liveOrigin = new URL(page.url()).origin;
          const start = await page.request.get(
            `${liveOrigin}/claim/start?new=1`,
            {
              maxRedirects: 0,
              headers: vercelProtectionBypassHeaders(),
            }
          );
          expect(start.status()).toBe(307);
          const cookies = await page.context().cookies();
          expect(cookies.find(c => c.name === 'jv_claim_flow')?.value).toBe(
            '1'
          );
          expect(cookies.find(c => c.name === 'jovie_plan_intent')?.value).toBe(
            'pro'
          );
          return 'claim start captured pro intent for the canary';
        }
      );

      // Portal results are rejected; a per-walk runId avoids idempotent replay.
      const walkNonce = `${Date.now().toString(36)}-${process.hrtime.bigint()}`;
      const startCanaryCheckout = async (walk: 'cancel' | 'success') =>
        requireCanaryCheckout(
          await createCheckoutSession(page, priceId, {
            source: 'onboarding',
            returnTo: '/chat?from=onboarding',
            runId: `canary-checkout-${walkNonce}-${walk}`,
          }),
          blockConeWalk
        );
      const { sessionId } = await startCanaryCheckout('cancel');

      const requireSignupPrice = (id: string) =>
        requireSignupPriceCheckout(
          page,
          stripeClient,
          PRODCERT_CLAIM_CANARY_EMAIL,
          id
        );
      const { session, chargedPriceId } = await requireSignupPrice(sessionId);

      const appUserId = session.metadata?.clerk_user_id ?? '';
      expect(appUserId).not.toBe('');
      const customerId =
        typeof session.customer === 'string'
          ? session.customer
          : (session.customer?.id ?? '');

      // Cancel path FIRST (before the subscription exists): the session's
      // cancel_url is the claim cancel state, and expiring the session can
      // never grant an entitlement.
      await certStep(
        'checkout',
        'synthetic-control-checkout-cancel-truthful',
        async () => {
          expect(session.cancel_url).toMatch(
            /\/claim\?state=checkout_canceled$/
          );
          await expireRunOwnedTestCheckoutSession(
            stripeClient,
            sessionId,
            appUserId
          );
          const status = await getBillingStatus(page);
          expect(status.isPro).toBe(false);
          return 'cancel URL truthful; expired session granted no entitlement';
        }
      );
      const successSession = await startCanaryCheckout('success'); // live one
      expect(successSession.sessionId).not.toBe(sessionId);
      const paid = await requireSignupPrice(successSession.sessionId);
      expect(paid.chargedPriceId).toBe(chargedPriceId);

      // Failure path: an attachable-but-declining fixture never grants either.
      await certStep(
        'checkout',
        'synthetic-control-checkout-failure-truthful',
        async () => {
          const failing = await stripeClient.paymentMethods.attach(
            'pm_card_chargeCustomerFail',
            { customer: customerId }
          );
          let declined = false;
          try {
            await stripeClient.subscriptions.create({
              customer: customerId,
              items: [{ price: chargedPriceId }],
              default_payment_method: failing.id,
              payment_behavior: 'error_if_incomplete',
            });
          } catch {
            declined = true;
          }
          expect(declined).toBe(true);
          const status = await getBillingStatus(page);
          expect(status.isPro).toBe(false);
          return 'declined payment granted no entitlement';
        }
      );

      // Success path: materialize Stripe's documented test-mode completion
      // for the REAL app-created session and post the signed event through
      // the REAL webhook route.
      const completed = await materializeTestCheckoutCompletion(stripeClient, {
        sessionId: successSession.sessionId,
        priceId: chargedPriceId,
        appUserId,
        email: PRODCERT_CLAIM_CANARY_EMAIL,
      });
      const webhook = createSignedStripeWebhook(
        stripeClient,
        'checkout.session.completed',
        completed.session
      );
      expect((await postStripeWebhook(page, webhook)).ok()).toBeTruthy();

      await certStep(
        'checkout',
        'synthetic-control-checkout-payment-is-authority',
        async () => {
          const status = await getBillingStatus(page);
          expect(status.isPro).toBe(true);
          expect(status.stripeSubscriptionId).toBe(completed.subscriptionId);
          return 'entitlement exists only after the verified test payment webhook';
        }
      );

      // Stripe still reports this synthetic control's original Session open,
      // and paid success needs a Stripe-complete session
      // (JOV-6442): the truthful return is recovery with no paid claim. The
      // complete-session render is unit-tested (checkout-session, page).
      await certStep(
        'checkout',
        'synthetic-control-checkout-success-truthful',
        async () => {
          await page.goto(
            `/billing/success?session_id=${successSession.sessionId}`,
            { waitUntil: 'domcontentloaded' }
          );
          await expect(
            page.getByTestId('checkout-success-recovery')
          ).toBeVisible({
            timeout: 30_000,
          });
          await expect(
            page.getByTestId('checkout-resume-open-session')
          ).toHaveAttribute('href', successSession.url);
          await expect(page.getByTestId('checkout-success-paid')).toHaveCount(
            0
          );
          await expect(page.getByText(/^You're on /)).toHaveCount(0);
          return 'success return claims payment only when Stripe reports the session complete';
        }
      );

      await certStep(
        'checkout',
        'synthetic-control-checkout-entitlement-agrees',
        async () => {
          const status = await getBillingStatus(page);
          expect(status.isPro).toBe(true);
          expect(status.plan).toBe('pro');
          const subscription = await stripeClient.subscriptions.retrieve(
            completed.subscriptionId
          );
          expect(subscription.status).toBe('active');
          expect(subscription.livemode).toBe(false);
          return 'app entitlement agrees with Stripe test subscription state';
        }
      );

      await certStep(
        'checkout',
        'synthetic-control-checkout-retry-idempotent',
        async () => {
          // Redeliver the SAME signed event: the second delivery must be
          // reconcilable without changing the entitlement.
          expect((await postStripeWebhook(page, webhook)).ok()).toBeTruthy();
          const status = await getBillingStatus(page);
          expect(status.isPro).toBe(true);
          expect(status.plan).toBe('pro');
          return 'webhook redelivery left the entitlement unchanged';
        }
      );

      // Activation cases (JOV-6920 post-pay phase).
      await certStep(
        'onboarding',
        'synthetic-control-activation-immediate-value',
        async () => {
          const status = await getBillingStatus(page);
          expect(status.isPro).toBe(true);
          await page.goto(APP_ROUTES.DASHBOARD, {
            waitUntil: 'domcontentloaded',
          });
          await waitForProductionOnboardingLanding(page, origin);
          return 'paid canary reaches usable profile setup right after payment';
        }
      );
      await certStep(
        'onboarding',
        'synthetic-control-activation-visible-path',
        async () => {
          // Billing settings read the real entitlement and name the next step.
          await page.goto(APP_ROUTES.SETTINGS_BILLING, {
            waitUntil: 'domcontentloaded',
          });
          await expect(
            page
              .getByText(`${PRO_PLAN_DISPLAY_NAME} plan`, { exact: true })
              .first()
          ).toBeVisible({ timeout: 30_000 });
          await expect(
            page.getByRole('button', { name: /Manage in Stripe/ }).first()
          ).toBeVisible();
          return 'the paid plan shows as active with a visible next step';
        }
      );
      await certStep(
        'onboarding',
        'synthetic-control-activation-no-dead-end',
        async () => {
          const body = await page.textContent('body');
          expect(body).not.toMatch(/something went wrong|application error/i);
          return 'no dead-end/error surface after payment';
        }
      );
      await certStep(
        'onboarding',
        'synthetic-control-activation-continue-without-rescue',
        async () => {
          // The walk itself continues without founder intervention: the
          // profile setup remains usable and the session stays valid.
          await page.goto(APP_ROUTES.DASHBOARD, {
            waitUntil: 'domcontentloaded',
          });
          await waitForProductionOnboardingLanding(page, origin);
          return 'canary continues past payment without manual rescue';
        }
      );
    } catch (error) {
      primaryError = error;
      throw error;
    } finally {
      await restoreClaimCanary({
        page,
        stripeClient,
        origin,
        runTag: tag,
        primaryError,
      });
    }
  });
});
