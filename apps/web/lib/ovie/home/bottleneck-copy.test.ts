import { describe, expect, it } from 'vitest';
import { shortTitle, stepLabel } from './bottleneck-copy';
import type { CompanyBlocker } from './company-blocker';

function blocker(
  kind: CompanyBlocker['kind'],
  step: CompanyBlocker['step'],
  tone: CompanyBlocker['tone'] = 'bad'
): CompanyBlocker {
  return {
    schema: 'jovie.company-blocker/v1',
    id: `${kind}:${step}`,
    kind,
    step,
    tone,
    text: '',
    detailsHref: '',
    since: null,
    nextAction: null,
    observedAt: '2026-11-22T00:00:00.000Z',
  };
}

describe('stepLabel', () => {
  it.each([
    ['public_profile', 'Profile'],
    ['homepage_entry', 'Homepage'],
    ['onboarding_auth_claim', 'Claim'],
    ['checkout_payment_entitlement', 'Checkout'],
    ['activation_dashboard', 'Activation'],
    ['claim_attempted', 'Claim Attempted'],
  ])('labels %s as %s', (step, label) => {
    expect(stepLabel(step)).toBe(label);
  });
});

describe('shortTitle', () => {
  it.each([
    ['certification', 'public_profile'],
    ['funnel', 'checkout_started'],
  ] as const)('keeps a warning about %s %s unproven', (kind, step) => {
    expect(shortTitle(blocker(kind, step, 'warn'))).toBe(
      "We can't see the bottleneck yet"
    );
  });

  it.each([
    ['public_profile', 'Public profile'],
    ['homepage_entry', 'Homepage entry'],
    ['onboarding_auth_claim', 'Sign-up and claim'],
    ['checkout_payment_entitlement', 'Checkout'],
    ['activation_dashboard', 'First use after paying'],
  ] as const)('reports a failed %s certification', (step, name) => {
    expect(shortTitle(blocker('certification', step))).toBe(
      `${name} certification needs attention`
    );
  });

  it('names a measured funnel drop as a revenue blocker', () => {
    expect(shortTitle(blocker('funnel', 'checkout_started'))).toBe(
      'Checkout Started is blocking revenue'
    );
  });
});
