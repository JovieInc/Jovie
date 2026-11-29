import { expect, type Page, test } from '@playwright/test';
import { APP_ROUTES } from '@/constants/routes';
import { PRO_PLAN_DISPLAY_NAME } from '@/lib/config/plan-prices';
import { PRODCERT_CLAIM_CANARY_EMAIL } from '@/lib/synthetic/prodcert-identities';
import {
  assertCanaryResetSurfaceReady,
  CanaryResetRateLimitedError,
  ClaimCanaryNotProvisionedError,
  canaryResetConfigured,
  resetClaimCanary,
} from './helpers/canary-reset-client';
import { ensureUserIsFree } from './helpers/ensure-user-is-free';
import { requireCanaryCheckout } from './helpers/require-canary-checkout';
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
  waitForProductionDashboardContent,
} from './utils/production-auth-interaction';
import { waitForProductionAuthOtp } from './utils/production-auth-otp';

/**
 * Sanctioned Stripe TEST-MODE canary checkout producer (JOV-9826 / JOV-6920).
 *
 * The JOV-6920 full-cone scoreboard names 8 checkout/payment + 4 activation
 * cases that need a verified test-mode payment folded into the prod cert.
 * This producer is that walk, bound to the ONE fixed claim-walk canary:
 *
 *   - reset → the canary starts in its exact pre-claim state (JOV-9826
 *     `/api/internal/canary/reset`, CRON_SECRET bearer + single-use
 *     `canary_reset` passage token);
 *   - the canary signs in through the REAL production OTP flow and creates
 *     the checkout session through the REAL `/api/stripe/checkout` route;
 *   - Stripe forbids automating its hosted Checkout UI, so payment is
 *     completed with Stripe's documented test PaymentMethod fixtures and
 *     the signed event goes through the REAL webhook route (the
 *     claim-checkout dogfood precedent, JOV-8805);
 *   - every JOV-6920 cone case is recorded as a prod-cert step (cone-*
 *     check ids) and the canary is reset again in teardown.
 *
 * Test mode only: getRequiredStripeTestContext fails closed on a live key,
 * another account, or a price that is not the $12 fixture. Missing Stripe
 * TEST custody records cone-* as blocked (never Playwright-skip soft-green).
 * No live charges; no real artist profile is ever touched.
 */

recordCertCapabilities({
  checkout: [
    'cone-checkout-success-truthful',
    'cone-checkout-cancel-truthful',
    'cone-checkout-failure-truthful',
    'cone-checkout-payment-is-authority',
    'cone-checkout-entitlement-agrees',
    'cone-checkout-retry-idempotent',
  ],
  onboarding: [
    'cone-activation-immediate-value',
    'cone-activation-visible-path',
    'cone-activation-no-dead-end',
    'cone-activation-continue-without-rescue',
  ],
});

/**
 * Sign the fixed claim-walk canary up through the real production
 * email-code flow. Used once per environment, when the reset endpoint
 * reports the account missing; every later run just resets it.
 */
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
  await codeInput.fill(code);
  await signedIn;
}

test.describe('Canary claim checkout producer (Stripe test mode)', () => {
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

  test('reset → claim → test-mode payment → activation → reset', async ({
    page,
  }, testInfo) => {
    const origin = requireOrigin(testInfo.project.use.baseURL);
    const tag = runTag();

    const blockConeWalk = (detail: string) => {
      for (const id of [
        'cone-checkout-success-truthful',
        'cone-checkout-payment-is-authority',
        'cone-checkout-entitlement-agrees',
        'cone-checkout-retry-idempotent',
      ]) {
        certStepBlocked('checkout', id, detail);
      }
      for (const id of [
        'cone-activation-immediate-value',
        'cone-activation-visible-path',
        'cone-activation-no-dead-end',
        'cone-activation-continue-without-rescue',
      ]) {
        certStepBlocked('onboarding', id, detail);
      }
    };

    // Fail closed — never Playwright-skip. A skipped walk only writes
    // recordCertCapabilities mapping and looks like a false green on the
    // scoreboard (postdeploy 44941778256: empty STRIPE_* → 1 skipped).
    let stripeClient: Awaited<
      ReturnType<typeof getRequiredStripeTestContext>
    >['stripeClient'];
    let priceId: string;
    try {
      ({ stripeClient, priceId } = await getRequiredStripeTestContext());
    } catch (error) {
      blockConeWalk(
        `Stripe TEST custody unavailable: ${String(error)} (need Preview – jovie STRIPE_SECRET_KEY/STRIPE_WEBHOOK_SECRET + pinned $12 fixtures)`
      );
      throw error;
    }

    // The walk cannot even start without the reset secrets: record the
    // blocked steps so the cert shows the exact unblock, then fail — the
    // producer must never be silently absent (a skipped walk is exactly the
    // false-green the scoreboard exists to prevent).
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
        // Budget, not config: the shared canary-walk passage-grant window is
        // the cross-run ceiling, and the reset window is PER RUN TAG — a
        // single walk's retries can never be denied by another run's
        // consumption (red 45366385483: the prior GLOBAL reset key was
        // burned by every run and retry, so deploy storms exhausted any
        // fixed size). Name the condition and fail — the walk never skips,
        // but the red must say "hourly budget", not an opaque 429 (and
        // never the opaque 401 the passage-budget denial masqueraded as,
        // red 45350750159).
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
      await codeInput.fill(verificationCode);
      await authenticatedRedirect;
      await waitForProductionDashboardContent(page);

      // Payment authority ordering: BEFORE any payment the canary is free.
      // The personaEmail sweep is load-bearing for the canary (JOV-8805
      // class, red 45369972300): a previous walk whose teardown died — or
      // whose reset 401/429'd — leaves the subscription active Stripe-side
      // while the canary reset clears the local rows, and the next checkout
      // is then answered with the already-subscribed billing-portal session
      // (`bps_...`) instead of a checkout session.
      await ensureUserIsFree(page, stripeClient, PRODCERT_CLAIM_CANARY_EMAIL);
      await detachCustomerPaymentMethods(
        stripeClient,
        PRODCERT_CLAIM_CANARY_EMAIL
      );

      // Claim start captures Pro intent and the claim-flow marker.
      await certStep(
        'checkout',
        'cone-checkout-launches-owned-context',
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

      // Both checkout attempts must reject a portal result before using it.
      // The checkout route keys Stripe idempotency on user, price, source and
      // a 5 minute bucket, so a second identical request replays the first
      // session (already expired by the cancel walk). A per-walk runId
      // correlation gives each walk its own key and its own session.
      const walkNonce = `${Date.now().toString(36)}-${Math.random()
        .toString(36)
        .slice(2, 8)}`;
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

      const session = await stripeClient.checkout.sessions.retrieve(sessionId);
      expect(session.livemode).toBe(false);
      expect(session.amount_total).toBe(1200);
      expect(session.currency).toBe('usd');

      const appUserId = session.metadata?.clerk_user_id ?? '';
      expect(appUserId).not.toBe('');
      const customerId =
        typeof session.customer === 'string'
          ? session.customer
          : (session.customer?.id ?? '');

      // Cancel path FIRST (before the subscription exists): the session's
      // cancel_url is the claim cancel state, and expiring the session can
      // never grant an entitlement.
      await certStep('checkout', 'cone-checkout-cancel-truthful', async () => {
        expect(session.cancel_url).toMatch(/\/claim\?state=checkout_canceled$/);
        await expireRunOwnedTestCheckoutSession(
          stripeClient,
          sessionId,
          appUserId
        );
        const status = await getBillingStatus(page);
        expect(status.isPro).toBe(false);
        return 'cancel URL truthful; expired session granted no entitlement';
      });
      // The success walk needs a live session; create a fresh one.
      const successSession = await startCanaryCheckout('success');
      expect(successSession.sessionId).not.toBe(sessionId);

      // Failure path: a documented attachable-but-declining fixture never
      // grants an entitlement either.
      await certStep('checkout', 'cone-checkout-failure-truthful', async () => {
        const failing = await stripeClient.paymentMethods.attach(
          'pm_card_chargeCustomerFail',
          { customer: customerId }
        );
        let declined = false;
        try {
          await stripeClient.subscriptions.create({
            customer: customerId,
            items: [{ price: priceId }],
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
      });

      // Success path: materialize Stripe's documented test-mode completion
      // for the REAL app-created session and post the signed event through
      // the REAL webhook route.
      const completed = await materializeTestCheckoutCompletion(stripeClient, {
        sessionId: successSession.sessionId,
        priceId,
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
        'cone-checkout-payment-is-authority',
        async () => {
          const status = await getBillingStatus(page);
          expect(status.isPro).toBe(true);
          expect(status.stripeSubscriptionId).toBe(completed.subscriptionId);
          return 'entitlement exists only after the verified test payment webhook';
        }
      );

      // Stripe still reports this session open (its hosted UI can't be
      // automated), and paid success needs a Stripe-complete session
      // (JOV-6442): the truthful return is recovery with no paid claim. The
      // complete-session render is unit-tested (checkout-session, page).
      await certStep('checkout', 'cone-checkout-success-truthful', async () => {
        await page.goto(
          `/billing/success?session_id=${successSession.sessionId}`,
          { waitUntil: 'domcontentloaded' }
        );
        await expect(page.getByTestId('checkout-success-recovery')).toBeVisible(
          {
            timeout: 30_000,
          }
        );
        await expect(
          page.getByText(/checkout session is still open/)
        ).toBeVisible();
        await expect(page.getByTestId('checkout-success-paid')).toHaveCount(0);
        await expect(page.getByText(/You're on .+: unlocked/)).toHaveCount(0);
        return 'success return claims payment only when Stripe reports the session complete';
      });

      await certStep(
        'checkout',
        'cone-checkout-entitlement-agrees',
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

      await certStep('checkout', 'cone-checkout-retry-idempotent', async () => {
        // Redeliver the SAME signed event: the second delivery must be
        // reconcilable without changing the entitlement.
        expect((await postStripeWebhook(page, webhook)).ok()).toBeTruthy();
        const status = await getBillingStatus(page);
        expect(status.isPro).toBe(true);
        expect(status.plan).toBe('pro');
        return 'webhook redelivery left the entitlement unchanged';
      });

      // Activation cases (JOV-6920 post-pay phase).
      await certStep(
        'onboarding',
        'cone-activation-immediate-value',
        async () => {
          const status = await getBillingStatus(page);
          expect(status.isPro).toBe(true);
          await page.goto(APP_ROUTES.DASHBOARD, {
            waitUntil: 'domcontentloaded',
          });
          await waitForProductionDashboardContent(page);
          return 'paid canary lands on a working dashboard right after payment';
        }
      );
      await certStep('onboarding', 'cone-activation-visible-path', async () => {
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
      });
      await certStep('onboarding', 'cone-activation-no-dead-end', async () => {
        const body = await page.textContent('body');
        expect(body).not.toMatch(/something went wrong|application error/i);
        return 'no dead-end/error surface after payment';
      });
      await certStep(
        'onboarding',
        'cone-activation-continue-without-rescue',
        async () => {
          // The walk itself continues without founder intervention: the
          // dashboard renders and the session stays valid.
          await page.goto(APP_ROUTES.DASHBOARD, {
            waitUntil: 'domcontentloaded',
          });
          await waitForProductionDashboardContent(page);
          return 'canary continues past payment without manual rescue';
        }
      );
    } finally {
      // The canary returns to its exact pre-claim state: subscription
      // canceled Stripe-side (with the persona orphan sweep so no
      // provider-only subscription survives the local reset), test payment
      // methods detached, then the canary-reset endpoint unclaims the
      // reserved handle.
      try {
        await ensureUserIsFree(page, stripeClient, PRODCERT_CLAIM_CANARY_EMAIL);
      } finally {
        try {
          await detachCustomerPaymentMethods(
            stripeClient,
            PRODCERT_CLAIM_CANARY_EMAIL
          );
        } finally {
          await resetClaimCanary({
            request: page.request,
            origin,
            runTag: tag,
          });
        }
      }
    }
  });
});
