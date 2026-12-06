import { describe, expect, it } from 'vitest';
import { assertOriginalCheckoutGrant } from '../../e2e/helpers/original-checkout-grant';

const expected = {
  eventId: 'evt_provider_original',
  customerId: 'cus_original',
  subscriptionId: 'sub_original',
  priceId: 'price_pro',
  profileId: 'profile_owned',
  appSha: 'a'.repeat(40),
  deploymentId: 'dpl_exactPreview',
};
function receipt() {
  return {
    eventId: expected.eventId,
    eventType: 'checkout.session.completed',
    processedAt: '2026-01-01T00:00:00Z',
    eventCount: 1,
    grantCount: 1,
    isPro: true,
    plan: 'pro',
    customerId: expected.customerId,
    subscriptionId: expected.subscriptionId,
    priceId: expected.priceId,
    profileId: expected.profileId,
    grantState: {
      isPro: true,
      plan: 'pro',
      stripeCustomerId: expected.customerId,
      stripeSubscriptionId: expected.subscriptionId,
      stripePriceId: expected.priceId,
    },
    webhookRuntime: {
      commitSha: expected.appSha,
      environment: 'preview',
      deploymentId: expected.deploymentId,
    },
  };
}

describe('original Checkout grant provenance', () => {
  it('accepts only a durable grant from the exact Preview handler deployment', () => {
    expect(() =>
      assertOriginalCheckoutGrant(receipt(), expected)
    ).not.toThrow();
  });

  it.each([
    ['newer staging alias', { commitSha: 'b'.repeat(40) }],
    ['same SHA on another deployment', { deploymentId: 'dpl_otherPreview' }],
    ['production handler', { environment: 'production' }],
    ['missing runtime SHA', { commitSha: undefined }],
    ['missing runtime deployment', { deploymentId: undefined }],
  ])('rejects %s even though the shared database is paid', (_label, drift) => {
    const candidate = receipt();
    expect(() =>
      assertOriginalCheckoutGrant(
        {
          ...candidate,
          webhookRuntime: { ...candidate.webhookRuntime, ...drift },
        },
        expected
      )
    ).toThrow(/exact certified Preview handler build/);
  });

  it.each([
    undefined,
    null,
    {},
    { isPro: true },
    { ...receipt(), webhookRuntime: null },
  ])('rejects absent or unstamped audit evidence', candidate => {
    expect(() => assertOriginalCheckoutGrant(candidate, expected)).toThrow();
  });

  it.each([
    { eventId: 'evt_another' },
    { eventCount: 2 },
    { grantCount: 0 },
    { grantCount: 2 },
    { processedAt: null },
    { eventType: 'customer.subscription.created' },
    { isPro: false },
    { profileId: 'another-profile' },
    { subscriptionId: 'sub_separate_fixture' },
    {
      grantState: {
        ...receipt().grantState,
        stripeSubscriptionId: 'sub_other',
      },
    },
  ])('rejects an unrelated or non-authoritative grant %j', drift => {
    expect(() =>
      assertOriginalCheckoutGrant({ ...receipt(), ...drift }, expected)
    ).toThrow(/exactly one matching paid grant/);
  });

  it.each([
    { appSha: undefined },
    { appSha: 'short' },
    { deploymentId: undefined },
    { deploymentId: 'unbound' },
  ])('rejects missing certificate target identity %j', drift => {
    expect(() =>
      assertOriginalCheckoutGrant(receipt(), { ...expected, ...drift })
    ).toThrow(/exact certified Preview handler build/);
  });
});
