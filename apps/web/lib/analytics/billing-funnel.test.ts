import { describe, expect, it } from 'vitest';
import {
  BILLING_FUNNEL_CONTRACT_VERSION,
  buildBillingFunnelCounts,
  COMPANY_FUNNEL_EVENT_NAMES,
} from './billing-funnel';

describe('buildBillingFunnelCounts', () => {
  it('sums mapped durable event names and treats missing as zero', () => {
    expect(
      buildBillingFunnelCounts(
        {
          onboarding_checkout_shown: 4,
          checkout_initiated: 2,
          claim_started: 7,
        },
        '2026-12-01T20:00:00.000Z'
      )
    ).toEqual({
      contractVersion: BILLING_FUNNEL_CONTRACT_VERSION,
      observedAt: '2026-12-01T20:00:00.000Z',
      sourceWindow: 'rolling-7d',
      checkout_shown: 4,
      checkout_started: 2,
      claim_attempted: 7,
    });
  });

  it('returns measured zeros when the ledger has no matching rows', () => {
    expect(
      buildBillingFunnelCounts({}, '2026-12-01T20:00:00.000Z')
    ).toMatchObject({
      checkout_shown: 0,
      checkout_started: 0,
      claim_attempted: 0,
    });
  });

  it('maps company-state fields onto the durable event names Tim already emits', () => {
    expect([...COMPANY_FUNNEL_EVENT_NAMES.checkout_shown]).toEqual([
      'onboarding_checkout_shown',
    ]);
    expect([...COMPANY_FUNNEL_EVENT_NAMES.checkout_started]).toEqual([
      'checkout_initiated',
    ]);
    expect([...COMPANY_FUNNEL_EVENT_NAMES.claim_attempted]).toEqual([
      'claim_started',
    ]);
  });
});
