import { neon } from '@neondatabase/serverless';
import { expect, type Page, test } from '@playwright/test';
import { APP_ROUTES } from '@/constants/routes';
import { syntheticBrowser } from '../../../../../scripts/lib/synthetic-browser.cjs';
import {
  certStep,
  certStepBlocked,
  recordCertCapabilities,
} from '../utils/prod-cert-steps';
import { captureBranch, captureFreeReturn } from './flow-storyboard';
import { expectAppMain } from './golden-path-app-main';
import type { PaidJourneyContext } from './golden-path-billing';
import { prepareCertifiedCheckout } from './golden-path-checkout-fixture';
import { prepareGoldenPathEmailOtp } from './golden-path-preview';
import { readHostedCheckoutFormProgress } from './hosted-checkout-form';
import { assertOriginalCheckoutGrant } from './original-checkout-grant';
import {
  assertOriginalCheckoutProof,
  readOriginalCheckoutPaymentProgress,
  readOriginalCheckoutProof,
} from './original-checkout-proof';
import {
  completeCardPayment,
  getBillingStatus,
  postStripeWebhook,
  TEST_CARD_SUCCESS,
} from './stripe-helpers';
import { assertStripeProviderRoute } from './stripe-provider-route';

export const PAID_CHECKS = {
  checkout: [
    'cone-checkout-launches-owned-context',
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

export function paidTasksWorkspace(page: Page) {
  // Next can retain a hidden copy of the route while the live shell mounts.
  return page.getByTestId('tasks-workspace').filter({ visible: true });
}

/**
 * Same claimed actor/profile, genuine hosted Sandbox payment, provider-delivered
 * event, durable entitlement, and a paid mutation in a NEW authenticated session.
 * The synthetic webhook controls remain in golden-path-billing/canary specs.
 */
export async function completeCertifiedPaidJourney(
  context: PaidJourneyContext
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
  let fixture: Awaited<ReturnType<typeof prepareCertifiedCheckout>> | null =
    null;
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
  try {
    const prepared = await prepareCertifiedCheckout(context);
    fixture = prepared;
    const { origin, stripeClient, priceId, expectOwnedContext } = prepared;
    await captureFreeReturn(page);
    const checkout = await step(
      'checkout',
      'cone-checkout-launches-owned-context',
      async () => {
        const session = await prepared.create('paid');
        await page.waitForURL(
          url =>
            url.origin === 'https://checkout.stripe.com' &&
            url.pathname === new URL(session.url).pathname
        );
        return session;
      }
    );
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
          stripeClient,
          appSha: process.env.EXPECTED_COMMIT_SHA,
          deploymentId: process.env.PROD_CERT_DEPLOYMENT_ID,
          record: receipt =>
            test.info().attach('stripe-provider-route.json', {
              contentType: 'application/json',
              body: JSON.stringify(receipt),
            }),
        });
        try {
          await completeCardPayment(page, TEST_CARD_SUCCESS);
        } catch (error) {
          const [form, provider] = await Promise.all([
            readHostedCheckoutFormProgress(page).catch(() => 'unavailable'),
            readOriginalCheckoutPaymentProgress(stripeClient, expected).catch(
              () => 'unavailable'
            ),
          ]);
          throw new Error(
            `Original Stripe TEST Checkout did not return (form=${JSON.stringify(form)}, provider=${JSON.stringify(provider)})`,
            { cause: error }
          );
        }
        expect(new URL(page.url()).origin).toBe(origin);
        const original = await readOriginalCheckoutProof(
          stripeClient,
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
      const returned = new URL(page.url());
      expect(returned.origin).toBe(origin);
      expect(returned.pathname).toBe('/billing/success');
      expect(returned.searchParams.get('session_id')).toBe(checkout.sessionId);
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
      await context.afterPayment();
      await captureBranch(page, 'first-paid');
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
        signature: stripeClient.webhooks.generateTestHeaderString({
          payload,
          secret,
        }),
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
    returningContext = await browser.newContext(
      syntheticBrowser({
        colorScheme: 'dark',
        baseURL: origin,
        storageState: { cookies: [], origins: [] },
      })
    );
    const freshPage = await returningContext.newPage();
    await step('checkout', 'cone-checkout-entitlement-agrees', async () => {
      const auth = await prepareGoldenPathEmailOtp(freshPage, {
        email,
        entryPath: '/signin',
      });
      try {
        await captureBranch(freshPage, 'returning-signin');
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
        stripeCustomerId: checkout.customerId,
        stripeSubscriptionId: ids.subscriptionId,
      });
      await expectOwnedContext();
    });
    const workspace = paidTasksWorkspace(freshPage);
    await step('onboarding', 'cone-activation-immediate-value', async () => {
      await freshPage.goto(`${origin}${APP_ROUTES.TASKS}`);
      try {
        await expect(workspace).toBeVisible({
          timeout: 30_000,
        });
      } finally {
        await captureBranch(freshPage, 'returning-paid');
      }
      await expect(
        freshPage.getByTestId('tasks-upgrade-interstitial')
      ).toHaveCount(0);
    });
    let persistedTaskId = '';
    const taskRow = () =>
      freshPage
        .getByTestId(`task-line-row-${persistedTaskId}`)
        .filter({ visible: true });
    const pane = freshPage
      .getByTestId('task-document-pane')
      .filter({ visible: true });
    const title = pane.getByRole('textbox', {
      name: 'Task Title',
      exact: true,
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
            if (rows.length === 1) persistedTaskId = rows[0].id;
            return rows.length;
          },
          { timeout: 30_000 }
        )
        .toBe(1);
      // Creation itself must open the document. A click here would mask a regression.
      await expect(title).toHaveValue(taskTitle);
      // On phones the document replaces the list. Desktop keeps the sidebar.
      const back = pane.getByRole('button', { name: 'Back', exact: true });
      if (await back.isVisible()) await back.click();
      await expect(taskRow()).toBeVisible();
    });
    await step('onboarding', 'cone-activation-no-dead-end', async () => {
      await freshPage.reload();
      await expect(taskRow()).toBeVisible();
      await taskRow().click();
      await expect(title).toHaveValue(taskTitle);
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
        await expectAppMain(freshPage);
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
        await fixture?.resetStripe();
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
        const [row] =
          await sql`SELECT count(*)::int AS count FROM tasks WHERE creator_profile_id=${profileId} AND title=${taskTitle}`;
        expect(row?.count).toBe(0);
      });
    } catch (error) {
      cleanupErrors.push(error);
    }
    if (cleanupErrors.length)
      throw new AggregateError(
        [primaryError, ...cleanupErrors].filter(Boolean),
        'Hosted Checkout proof or independent cleanup failed'
      );
    if (primaryError) throw primaryError;
  }
}
