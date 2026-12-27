import { neon } from '@neondatabase/serverless';
import { expect } from '@playwright/test';
import { paywall } from '@/lib/billing/offer/paywall';
import type { GoldenPathBillingContext } from './golden-path-billing';
import { endPublishedTrial, readMoneyUser } from './golden-path-money-user';
import {
  type CheckoutSessionResult,
  createCheckoutSession,
  deleteRunOwnedStripeCustomer,
  expireRunOwnedTestCheckoutSession,
  findRunOwnedStripeCustomerIds,
  getBillingStatus,
  getRequiredStripeTestContext,
  showPendingArtistTerms,
} from './stripe-helpers';

/** Both tracks prove that their own claimed identity, back on Free, starts Checkout. */
export async function prepareCertifiedCheckout(
  context: GoldenPathBillingContext
) {
  const {
    page,
    appUserId,
    betterAuthUserId,
    profileId,
    claimId,
    conversationId,
    email,
  } = context;
  const origin = new URL(page.url()).origin;
  if (
    process.env.EXPECTED_VERCEL_ENVIRONMENT !== 'preview' ||
    origin !== process.env.EXPECTED_VERCEL_DEPLOYMENT_ORIGIN
  ) {
    throw new Error(
      'Checkout certification requires its pinned isolated Preview origin'
    );
  }
  const sql = neon(context.databaseUrl);
  const { stripeClient, priceId } = await getRequiredStripeTestContext();
  async function expectOwnedContext() {
    const [owner] = await sql`
      SELECT u.active_profile_id AS "profileId", cp.spotify_id AS "linkedSpotifyId",
        cp.settings #>> '{onboarding,selectedSpotifyArtistId}' AS "spotifyId",
        (SELECT count(*)::int FROM user_profile_claims c WHERE c.user_id=u.id
          AND c.creator_profile_id=cp.id AND c.id=${claimId} AND c.role='owner') AS "claimCount"
      FROM users u JOIN creator_profiles cp ON cp.id=${profileId} AND cp.user_id=u.id
      WHERE u.id=${appUserId} AND u.better_auth_user_id=${betterAuthUserId} AND cp.is_claimed=true
    `;
    expect(owner).toMatchObject({
      profileId,
      linkedSpotifyId: null,
      spotifyId: context.spotifyArtistId,
      claimCount: 1,
    });
  }
  await expectOwnedContext();
  await endPublishedTrial(sql, { appUserId, betterAuthUserId });
  expect(await readMoneyUser(sql, appUserId)).toMatchObject({
    isPro: false,
    plan: 'free',
  });
  expect(await getBillingStatus(page)).toMatchObject({
    isPro: false,
    plan: 'free',
  });

  const sessions: string[] = [];
  const customers = new Set<string>();
  let attemptedCheckout = false;
  function returnUrl(url: string | null) {
    if (!url) throw new Error('Checkout omitted its return URL');
    expect(
      new URL(url).origin,
      'Checkout must return to the exact certified Preview'
    ).toBe(origin);
    return url;
  }
  async function create(suffix: 'paid' | 'cancel' | 'decline') {
    expect(new URL(page.url()).origin).toBe(origin);
    attemptedCheckout = true;
    await showPendingArtistTerms(page);
    const correlation = {
      claimId,
      candidateId: profileId,
      runId: `${conversationId}-${suffix}`,
      offerVersion: 'golden-path-original-checkout-v1',
      firstTouch: 'anonymous-artist-claim',
    };
    let checkout: CheckoutSessionResult;
    if (suffix === 'paid') {
      // Preserve the provider-proof run identifiers. The page must supply
      // the price, consent, proof terms and return destination itself.
      const endpoint = '**/api/stripe/checkout';
      const answered = Promise.withResolvers<{
        ok: boolean;
        body: CheckoutSessionResult;
      }>();
      await page.route(
        endpoint,
        async route => {
          const body = route.request().postDataJSON();
          expect(body).toMatchObject({
            priceId,
            source: 'onboarding',
            humanConfirmed: true,
            proofTermsShown: true,
            showBillingReceipt: true,
          });
          // The page leaves for Stripe the moment it reads this answer, which
          // drops the body from the browser. Read it here, before the page.
          const response = await route.fetch({
            postData: JSON.stringify({ ...body, ...correlation }),
          });
          answered.resolve({ ok: response.ok(), body: await response.json() });
          await route.fulfill({ response });
        },
        { times: 1 }
      );
      await page.getByRole('button', { name: paywall.button }).click();
      const answer = await answered.promise;
      expect(answer.ok).toBe(true);
      checkout = answer.body;
    } else {
      checkout = await createCheckoutSession(page, priceId, {
        proofTermsShown: true,
        ...correlation,
      });
    }
    expect(checkout.alreadySubscribed).not.toBe(true);
    expect(checkout.sessionId).toMatch(/^cs_test_/);
    sessions.push(checkout.sessionId);
    const session = await stripeClient.checkout.sessions.retrieve(
      checkout.sessionId
    );
    expect(session.livemode).toBe(false);
    expect(session.metadata).toMatchObject({
      clerk_user_id: appUserId,
      claim_id: claimId,
      candidate_id: profileId,
      run_id: `${conversationId}-${suffix}`,
    });
    returnUrl(session.success_url);
    const cancelUrl = returnUrl(session.cancel_url);
    expect(new URL(checkout.url).origin).toBe('https://checkout.stripe.com');
    const customerId =
      typeof session.customer === 'string'
        ? session.customer
        : session.customer?.id;
    if (!customerId) throw new Error('Original Checkout omitted its customer');
    customers.add(customerId);
    return { ...checkout, session, cancelUrl, customerId };
  }

  async function resetStripe() {
    if (!attemptedCheckout) return;
    const dispositions = await Promise.allSettled(
      sessions.map(session =>
        expireRunOwnedTestCheckoutSession(stripeClient, session, appUserId)
      )
    );
    // Checkout can create a customer before returning a Session to the browser.
    // Look up only this fresh actor's customers and still clean known ones if the lookup fails.
    const [lookup] = await Promise.allSettled([
      findRunOwnedStripeCustomerIds(stripeClient, appUserId, email),
    ]);
    if (lookup.status === 'fulfilled')
      for (const customer of lookup.value) customers.add(customer);
    const deleted = await Promise.allSettled(
      [...customers].map(async customer => {
        await deleteRunOwnedStripeCustomer(
          stripeClient,
          customer,
          appUserId,
          email
        );
        expect(await stripeClient.customers.retrieve(customer)).toMatchObject({
          deleted: true,
        });
      })
    );
    const errors = [...dispositions, lookup, ...deleted].flatMap(result =>
      result.status === 'rejected' ? [result.reason] : []
    );
    if (errors.length)
      throw new AggregateError(errors, 'Checkout fixture cleanup failed');
    await expect
      .poll(() => readMoneyUser(sql, appUserId), { timeout: 60_000 })
      .toMatchObject({ isPro: false, plan: 'free' });
  }

  return {
    origin,
    stripeClient,
    priceId,
    expectOwnedContext,
    create,
    resetStripe,
  };
}
