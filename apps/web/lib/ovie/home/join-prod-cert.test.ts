import { describe, expect, it } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';
import type { CompanyBlocker } from './company-blocker';
import {
  joinHomeBlockerWithProdCert,
  PROD_CERT_CLAIM_ISSUE,
} from './join-prod-cert';

const checkoutUnknown: CompanyBlocker = {
  schema: 'jovie.company-blocker/v1',
  id: 'certification:checkout_payment_entitlement',
  kind: 'certification',
  step: 'checkout_payment_entitlement',
  tone: 'warn',
  text: "Checkout isn't fully measured yet, so we can't confirm anyone can pay",
  detailsHref: APP_ROUTES.ADMIN_CERTIFICATIONS,
  since: null,
  nextAction: "We don't measure this yet. Ovie is adding the measurement.",
  observedAt: '2026-12-01T19:00:00.000Z',
};

describe('joinHomeBlockerWithProdCert', () => {
  it('joins unproven checkout to the live claim prod-cert bottleneck', () => {
    const joined = joinHomeBlockerWithProdCert(checkoutUnknown, {
      bottleneckId: 'claim',
      stages: [
        {
          id: 'claim',
          label: 'Claim a handle',
          status: 'blocked',
          detail: 'cone-claim-intent-survives-auth blocked',
          evidenceUrl: 'https://linear.app/jovie/issue/JOV-11623',
        },
      ],
    });
    expect(joined).toMatchObject({
      id: 'certification:onboarding_auth_claim',
      step: 'onboarding_auth_claim',
      tone: 'bad',
      detailsHref: 'https://linear.app/jovie/issue/JOV-11623',
      nextAction: expect.stringContaining(PROD_CERT_CLAIM_ISSUE),
    });
    expect(joined?.text).toContain('cone-claim-intent-survives-auth');
    expect(joined?.text).toContain(PROD_CERT_CLAIM_ISSUE);
  });

  it('leaves proven checkout red and non-claim bottlenecks alone', () => {
    expect(
      joinHomeBlockerWithProdCert(
        { ...checkoutUnknown, tone: 'bad' },
        {
          bottleneckId: 'claim',
          stages: [{ id: 'claim', label: 'Claim', status: 'blocked' }],
        }
      )
    ).toMatchObject({ step: 'checkout_payment_entitlement', tone: 'bad' });

    expect(
      joinHomeBlockerWithProdCert(checkoutUnknown, {
        bottleneckId: 'checkout',
        stages: [{ id: 'checkout', label: 'Checkout', status: 'failed' }],
      })
    ).toBe(checkoutUnknown);

    expect(joinHomeBlockerWithProdCert(checkoutUnknown, null)).toBe(
      checkoutUnknown
    );
  });
});
