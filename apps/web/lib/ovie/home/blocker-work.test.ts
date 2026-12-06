import { describe, expect, it } from 'vitest';
import type { HomeLoopRow } from '@/lib/home-loop/contract';
import { movingForBlocker } from './blocker-work';
import type { OvieShipStage } from './shipping-home';

function row(
  identifier: string,
  title: string,
  complete = false
): HomeLoopRow<OvieShipStage> {
  return {
    id: identifier,
    identifier,
    title,
    url: `https://linear.app/jovie/issue/${identifier}`,
    stage: 'building',
    stageIndex: 1,
    complete,
    attention: null,
    updatedAt: null,
  };
}

describe('movingForBlocker', () => {
  it('links the first relevant in-flight row in shipping order', () => {
    const checkout = row('JOV-1003', 'Clarify checkout recovery');

    expect(
      movingForBlocker(
        [
          row('JOV-1001', 'Repair lanes reporting'),
          row('JOV-1002', 'Restore billing access', true),
          checkout,
          row('JOV-1004', 'Improve payment retry'),
        ],
        'checkout_payment_entitlement'
      )
    ).toEqual({
      identifier: checkout.identifier,
      title: checkout.title,
      href: checkout.url,
    });
  });

  it.each([
    [
      'public_profile',
      'Cancel stale dashboard profile queries',
      'Speed up artist profile rendering',
    ],
    [
      'homepage_entry',
      'Fix changelog rendering and reentry',
      'Fix homepage rendering',
    ],
    ['onboarding_auth_claim', 'Fix dashboard rendering', 'Restore sign-in'],
    ['activation_dashboard', 'Improve checkout recovery', 'Speed up first use'],
    ['claim_completed', 'Restore sign-in', 'Restore claim confirmation'],
  ] as const)('recognizes work specific to %s', (step, unrelated, relevant) => {
    expect(
      movingForBlocker(
        [row('JOV-1001', unrelated), row('JOV-1002', relevant)],
        step
      )?.identifier
    ).toBe('JOV-1002');
  });

  it('preserves a missing URL on a matching row', () => {
    const checkout = { ...row('JOV-1001', 'Fix checkout'), url: null };
    expect(movingForBlocker([checkout], 'paid')?.href).toBeNull();
  });

  it('prefers a matching certification row over generic work and unrelated certification', () => {
    const rows = [
      row('JOV-1001', 'Clarify checkout recovery'),
      row('JOV-1002', 'Refresh homepage canary'),
      row('JOV-1003', 'Certify Stripe payment', true),
      row('JOV-1004', 'Measure checkout eligibility'),
    ];

    expect(movingForBlocker(rows, 'checkout_started')?.identifier).toBe(
      'JOV-1001'
    );
    expect(
      movingForBlocker(rows, 'checkout_started', {
        preferInstrumentation: true,
      })?.identifier
    ).toBe('JOV-1004');
  });

  it('falls back to an open certification owner even when its title lacks a step keyword', () => {
    expect(
      movingForBlocker(
        [
          row('JOV-6258', 'Refresh delivery records', true),
          row('JOV-1001', 'Clarify checkout recovery'),
          row('JOV-116230', 'Restore run status'),
          row('JOV-11623', 'Restore run status'),
        ],
        'paid',
        { preferInstrumentation: true }
      )?.identifier
    ).toBe('JOV-11623');
  });

  it('falls back to generic work when there is no open certification work', () => {
    expect(
      movingForBlocker(
        [
          row('JOV-1001', 'Certify Stripe payment', true),
          row('JOV-1002', 'Clarify checkout recovery'),
        ],
        'paid',
        { preferInstrumentation: true }
      )?.identifier
    ).toBe('JOV-1002');
  });

  it('returns null when all matching or preferred work is complete', () => {
    expect(
      movingForBlocker(
        [
          row('JOV-1001', 'Certify Stripe payment', true),
          row('JOV-1002', 'Repair lanes reporting'),
        ],
        'paid',
        { preferInstrumentation: true }
      )
    ).toBeNull();
    expect(movingForBlocker([], 'paid')).toBeNull();
  });
});
