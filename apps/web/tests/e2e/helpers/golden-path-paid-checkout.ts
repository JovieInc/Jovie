import { neon } from '@neondatabase/serverless';
import { expect, test } from '@playwright/test';
import { APP_ROUTES } from '@/constants/routes';
import {
  certStep,
  certStepBlocked,
  recordCertCapabilities,
} from '../utils/prod-cert-steps';
import type { GoldenPathBillingContext } from './golden-path-billing';
import { prepareGoldenPathEmailOtp } from './golden-path-preview';
import { expectHostedCardDecline, submitCardPayment } from './hosted-checkout';
import { assertOriginalCheckoutGrant } from './original-checkout-grant';
import {
  assertOriginalCheckoutProof,
  readOriginalCheckoutDecline,
  readOriginalCheckoutProof,
} from './original-checkout-proof';
import {
  completeCardPayment,
  createCheckoutSession,
  deleteRunOwnedStripeCustomer,
  expireRunOwnedTestCheckoutSession,
  getBillingStatus,
  getRequiredStripeTestContext,
  postStripeWebhook,
  TEST_CARD_DECLINE,
  TEST_CARD_SUCCESS,
} from './stripe-helpers';
import { assertStripeProviderRoute } from './stripe-provider-route';

const PAID_CHECKS = {
  checkout: [
    'cone-checkout-launches-owned-context',
    'cone-checkout-cancel-truthful',
    'cone-checkout-failure-truthful',
    'cone-checkout-payment-is-authority',
    'cone-checkout-success-truthful',
    'cone-checkout-entitlement-agrees',
    'cone-checkout-retry-idempotent',
    'paid-journey-reset-readback',
  ],
  onboarding: [
    'cone-activation-immediate-value',
    'cone-activation-visible-path',
    'cone-activation-no-dead-end',
    'cone-activation-continue-without-rescue',
  ],
} as const;
recordCertCapabilities(PAID_CHECKS);

/**
 * Same claimed actor/profile, genuine hosted Sandbox payment, provider-delivered
 * event, durable entitlement, and a paid mutation in a NEW authenticated session.
 * The synthetic webhook controls remain in golden-path-billing/canary specs.
 */
export async function completeCertifiedPaidJourney(
  context: GoldenPathBillingContext
) {
  const {
    page,
    browser,
    appUserId,
    betterAuthUserId,
    profileId,
    claimId,
    conversationId,
    databaseUrl,
    email,
  } = context;
  const origin = new URL(page.url()).origin;
  if (
    process.env.EXPECTED_VERCEL_ENVIRONMENT !== 'preview' ||
    origin !== process.env.EXPECTED_VERCEL_DEPLOYMENT_ORIGIN
  ) {
    throw new Error(
      'Paid certification requires its pinned isolated Preview origin'
    );
  }
  const sql = neon(databaseUrl);
  const observedChecks = new Set<string>();
  async function step<T>(
    surface: 'checkout' | 'onboarding',
    id: string,
    action: () => Promise<T>
  ) {
    observedChecks.add(id);
    return certStep(surface, id, action);
  }
  const taskTitle = `Sandbox purchase proof ${conversationId}`;
  const sessions: string[] = [];
  let customerId: string | null = null;
  let stripe:
    | Awaited<ReturnType<typeof getRequiredStripeTestContext>>['stripeClient']
    | null = null;
  let returningContext: Awaited<ReturnType<typeof browser.newContext>> | null =
    null;
  let primaryError: unknown;
  const readGrant = async (eventId: string) => {
    const [row] = await sql`
      SELECT u.is_pro AS "isPro", u.plan,
        u.stripe_customer_id AS "customerId", u.stripe_subscription_id AS "subscriptionId",
        u.stripe_price_id AS "priceId", u.active_profile_id AS "profileId",
        swe.stripe_event_id AS "eventId", swe.processed_at AS "processedAt", swe.type AS "eventType",
        (SELECT b.metadata->'webhookRuntime' FROM billing_audit_log b
          WHERE b.user_id = u.id AND b.stripe_event_id = ${eventId}
            AND b.event_type = 'subscription_created' AND b.source = 'webhook' LIMIT 1) AS "webhookRuntime",
        (SELECT b.new_state FROM billing_audit_log b
          WHERE b.user_id = u.id AND b.stripe_event_id = ${eventId}
            AND b.event_type = 'subscription_created' AND b.source = 'webhook' LIMIT 1) AS "grantState",
        (SELECT count(*)::int FROM billing_audit_log b
          WHERE b.user_id = u.id AND b.stripe_event_id = ${eventId}
            AND b.event_type = 'subscription_created' AND b.source = 'webhook') AS "grantCount",
        (SELECT count(*)::int FROM stripe_webhook_events e
          WHERE e.stripe_event_id = ${eventId}) AS "eventCount"
      FROM users u JOIN stripe_webhook_events swe ON swe.stripe_event_id = ${eventId}
      WHERE u.id = ${appUserId} AND u.better_auth_user_id = ${betterAuthUserId}
    `;
    return row ?? null;
  };
  const expectOwnedContext = async () => {
    const [owner] = await sql`
      SELECT u.active_profile_id AS "profileId", cp.spotify_id AS "spotifyId",
        (SELECT count(*)::int FROM user_profile_claims c WHERE c.user_id=u.id
          AND c.creator_profile_id=cp.id AND c.id=${claimId} AND c.role='owner') AS "claimCount"
      FROM users u JOIN creator_profiles cp ON cp.id=${profileId} AND cp.user_id=u.id
      WHERE u.id=${appUserId} AND u.better_auth_user_id=${betterAuthUserId} AND cp.is_claimed=true
    `;
    expect(owner).toMatchObject({
      profileId,
      spotifyId: context.spotifyArtistId,
      claimCount: 1,
    });
  };
  const assertReturnOrigin = (url: string | null) => {
    if (!url) throw new Error('Checkout omitted its return URL');
    expect(
      new URL(url).origin,
      'Checkout must return to the exact certified Preview'
    ).toBe(origin);
    return url;
  };
  try {
    const stripeContext = await getRequiredStripeTestContext();
    stripe = stripeContext.stripeClient;
    const { priceId } = stripeContext;
    await expectOwnedContext();
    expect(await getBillingStatus(page)).toMatchObject({
      isPro: false,
      plan: 'free',
    });
    await page.goto(`${origin}${APP_ROUTES.TASKS}`);
    await expect(page.getByTestId('tasks-upgrade-interstitial')).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'New Task', exact: true })
    ).toHaveCount(0);

    const create = async (suffix: string) => {
      const checkout = await createCheckoutSession(page, priceId, {
        claimId,
        candidateId: profileId,
        runId: `${conversationId}-${suffix}`,
        offerVersion: 'golden-path-original-checkout-v1',
        firstTouch: 'anonymous-artist-claim',
      });
      expect(checkout.alreadySubscribed).not.toBe(true);
      expect(checkout.sessionId).toMatch(/^cs_test_/);
      sessions.push(checkout.sessionId);
      const session =
        await stripeContext.stripeClient.checkout.sessions.retrieve(
          checkout.sessionId
        );
      expect(session.livemode).toBe(false);
      expect(session.metadata).toMatchObject({
        clerk_user_id: appUserId,
        claim_id: claimId,
        candidate_id: profileId,
        run_id: `${conversationId}-${suffix}`,
      });
      assertReturnOrigin(session.success_url);
      const cancelUrl = assertReturnOrigin(session.cancel_url);
      expect(new URL(checkout.url).hostname).toBe('checkout.stripe.com');
      const sessionCustomerId =
        typeof session.customer === 'string'
          ? session.customer
          : (session.customer?.id ?? null);
      if (!sessionCustomerId)
        throw new Error('Original Checkout omitted its customer');
      customerId = sessionCustomerId;
      return { ...checkout, session, cancelUrl, customerId: sessionCustomerId };
    };
    const cancel = await step(
      'checkout',
      'cone-checkout-launches-owned-context',
      async () => {
        await expectOwnedContext();
        return create('cancel');
      }
    );
    await step('checkout', 'cone-checkout-cancel-truthful', async () => {
      await page.goto(cancel.url);
      // The original Session's own cancel destination is used; no success redirect.
      await page.goto(cancel.cancelUrl);
      expect(new URL(page.url()).origin).toBe(origin);
      await expireRunOwnedTestCheckoutSession(
        stripeContext.stripeClient,
        cancel.sessionId,
        appUserId
      );
      expect(await getBillingStatus(page)).toMatchObject({
        isPro: false,
        plan: 'free',
      });
      await expect(page.getByTestId('checkout-success-status')).toHaveCount(0);
    });
    const checkout = await create('paid');
    await page.goto(checkout.url);
    await step('checkout', 'cone-checkout-failure-truthful', async () => {
      await submitCardPayment(page, TEST_CARD_DECLINE);
      await expectHostedCardDecline(page, () =>
        readOriginalCheckoutDecline(
          stripeContext.stripeClient,
          checkout.session
        )
      );
      const original =
        await stripeContext.stripeClient.checkout.sessions.retrieve(
          checkout.sessionId
        );
      expect(original).toMatchObject({
        status: 'open',
        payment_status: 'unpaid',
        subscription: null,
      });
      const [free] =
        await sql`SELECT is_pro AS "isPro", plan FROM users WHERE id=${appUserId}`;
      expect(free).toMatchObject({ isPro: false, plan: 'free' });
    });
    const expected = {
      sessionId: checkout.sessionId,
      appUserId,
      customerId: checkout.customerId,
      priceId,
      runId: `${conversationId}-paid`,
    };
    const proof = await step(
      'checkout',
      'cone-checkout-payment-is-authority',
      async () => {
        await assertStripeProviderRoute({
          stripeClient: stripeContext.stripeClient,
          appSha: process.env.EXPECTED_COMMIT_SHA,
          deploymentId: process.env.PROD_CERT_DEPLOYMENT_ID,
          record: receipt =>
            test.info().attach('stripe-provider-route.json', {
              contentType: 'application/json',
              body: JSON.stringify(receipt),
            }),
        });
        await completeCardPayment(page, TEST_CARD_SUCCESS);
        expect(new URL(page.url()).origin).toBe(origin);
        const original = await readOriginalCheckoutProof(
          stripeContext.stripeClient,
          expected
        );
        const ids = assertOriginalCheckoutProof(original, expected);
        // Do not post a local event to make this pass: actual provider delivery must
        // already have persisted exactly one grant for the original provider event.
        await expect(async () => {
          assertOriginalCheckoutGrant(await readGrant(ids.eventId), {
            ...ids,
            priceId,
            profileId,
            appSha: process.env.EXPECTED_COMMIT_SHA,
            deploymentId: process.env.PROD_CERT_DEPLOYMENT_ID,
          });
        }).toPass({ timeout: 60_000 });
        return original;
      }
    );
    const ids = assertOriginalCheckoutProof(proof, expected);
    await test.info().attach('original-checkout-provider-proof.json', {
      contentType: 'application/json',
      body: JSON.stringify({
        ...ids,
        appUserId,
        profileId,
        claimId,
        conversationId,
        status: proof.session.status,
        paymentStatus: proof.session.payment_status,
        providerEventType: proof.event.type,
        amountPaid: proof.invoice.amount_paid,
        currency: proof.invoice.currency,
        livemode: proof.session.livemode,
        origin,
        appSha: process.env.EXPECTED_COMMIT_SHA,
        grant: await readGrant(ids.eventId),
      }),
    });
    await step('checkout', 'cone-checkout-success-truthful', async () => {
      await page.goto(
        `${origin}/billing/success?session_id=${checkout.sessionId}`
      );
      await expect(page.getByTestId('checkout-success-status')).toBeVisible({
        timeout: 30_000,
      });
      await expect(page.getByTestId('checkout-success-recovery')).toHaveCount(
        0
      );
      expect(await getBillingStatus(page)).toMatchObject({
        isPro: true,
        plan: 'pro',
        stripeSubscriptionId: ids.subscriptionId,
      });
    });
    await step('checkout', 'cone-checkout-retry-idempotent', async () => {
      const payload = JSON.stringify(proof.event);
      const secret = process.env.STRIPE_WEBHOOK_SECRET;
      if (!secret)
        throw new Error(
          'Original-event replay requires the Preview webhook signing secret'
        );
      const replay = {
        eventId: ids.eventId,
        payload,
        signature: stripeContext.stripeClient.webhooks.generateTestHeaderString(
          { payload, secret }
        ),
      };
      // Replay transport is local, but the event is the unmodified provider event
      // whose first delivery and grant were independently observed above.
      expect((await postStripeWebhook(page, replay)).status()).toBe(200);
      await page.reload();
      await expect(page.getByTestId('checkout-success-status')).toBeVisible();
      expect(await readGrant(ids.eventId)).toMatchObject({
        grantCount: 1,
        eventCount: 1,
        subscriptionId: ids.subscriptionId,
      });
    });
    returningContext = await browser.newContext({
      baseURL: origin,
      storageState: { cookies: [], origins: [] },
    });
    const freshPage = await returningContext.newPage();
    await step('checkout', 'cone-checkout-entitlement-agrees', async () => {
      const auth = await prepareGoldenPathEmailOtp(freshPage, {
        email,
        entryPath: '/signin',
      });
      try {
        const signedIn = await auth.submit();
        expect(signedIn.betterAuthUserId).toBe(betterAuthUserId);
        await freshPage.waitForURL(url => !url.pathname.startsWith('/signin'));
      } finally {
        await auth.dispose();
      }
      expect(new URL(freshPage.url()).origin).toBe(origin);
      expect(await getBillingStatus(freshPage)).toMatchObject({
        isPro: true,
        plan: 'pro',
        stripeCustomerId: customerId,
        stripeSubscriptionId: ids.subscriptionId,
      });
      await expectOwnedContext();
    });
    await step('onboarding', 'cone-activation-immediate-value', async () => {
      await freshPage.goto(`${origin}${APP_ROUTES.TASKS}`);
      await expect(freshPage.getByTestId('tasks-workspace')).toBeVisible({
        timeout: 30_000,
      });
      await expect(
        freshPage.getByTestId('tasks-upgrade-interstitial')
      ).toHaveCount(0);
    });
    await step('onboarding', 'cone-activation-visible-path', async () => {
      const toolbar = freshPage.getByTestId('tasks-workspace-subheader');
      await toolbar
        .getByRole('button', { name: 'New Task', exact: true })
        .click();
      await toolbar
        .getByRole('textbox', { name: 'New Task Name', exact: true })
        .fill(taskTitle);
      await toolbar
        .getByRole('button', { name: 'Create', exact: true })
        .click();
      await expect
        .poll(
          async () => {
            const rows =
              await sql`SELECT id FROM tasks WHERE creator_profile_id=${profileId}
          AND title=${taskTitle} AND deleted_at IS NULL`;
            return rows.length;
          },
          { timeout: 30_000 }
        )
        .toBe(1);
      await expect(
        freshPage.getByText(taskTitle, { exact: true }).first()
      ).toBeVisible();
    });
    await step('onboarding', 'cone-activation-no-dead-end', async () => {
      await freshPage.reload();
      await expect(
        freshPage.getByText(taskTitle, { exact: true }).first()
      ).toBeVisible();
      await expect(
        freshPage.getByTestId('tasks-upgrade-interstitial')
      ).toHaveCount(0);
    });
    await step(
      'onboarding',
      'cone-activation-continue-without-rescue',
      async () => {
        await freshPage.goto(`${origin}${APP_ROUTES.RELEASES}`);
        expect(new URL(freshPage.url()).pathname).not.toMatch(
          /signin|onboarding|checkout/
        );
        await expect(freshPage.locator('main')).toBeVisible();
        await expectOwnedContext();
      }
    );
  } catch (error) {
    primaryError = error;
    for (const [surface, ids] of Object.entries(PAID_CHECKS)) {
      for (const id of ids)
        if (!observedChecks.has(id))
          certStepBlocked(
            surface,
            id,
            `Original hosted Checkout journey did not complete: ${String(error).split('\n')[0]}`
          );
    }
  } finally {
    const cleanups = [
      async () => {
        await returningContext?.close();
      },
      async () => {
        if (stripe)
          for (const session of sessions)
            await expireRunOwnedTestCheckoutSession(stripe, session, appUserId);
      },
      async () => {
        if (stripe && customerId)
          await deleteRunOwnedStripeCustomer(
            stripe,
            customerId,
            appUserId,
            email
          );
      },
      async () => {
        await sql`DELETE FROM tasks WHERE creator_profile_id=${profileId} AND title=${taskTitle}`;
      },
    ];
    const cleanupErrors: unknown[] = [];
    for (const cleanup of cleanups) {
      try {
        await cleanup();
      } catch (error) {
        cleanupErrors.push(error);
      }
    }
    try {
      await certStep('checkout', 'paid-journey-reset-readback', async () => {
        if (cleanupErrors.length)
          throw new AggregateError(
            cleanupErrors,
            'Paid fixture cleanup failed'
          );
        if (stripe && customerId)
          expect(await stripe.customers.retrieve(customerId)).toMatchObject({
            deleted: true,
          });
        const [row] =
          await sql`SELECT count(*)::int AS count FROM tasks WHERE creator_profile_id=${profileId} AND title=${taskTitle}`;
        expect(row?.count).toBe(0);
        if (customerId)
          await expect
            .poll(
              async () => {
                const [user] =
                  await sql`SELECT is_pro AS "isPro", plan FROM users WHERE id=${appUserId}`;
                return user;
              },
              { timeout: 60_000 }
            )
            .toMatchObject({ isPro: false, plan: 'free' });
      });
    } catch (error) {
      cleanupErrors.push(error);
    }
    if (primaryError || cleanupErrors.length)
      throw new AggregateError(
        [primaryError, ...cleanupErrors].filter(Boolean),
        'Hosted Checkout proof or independent cleanup failed'
      );
  }
}
