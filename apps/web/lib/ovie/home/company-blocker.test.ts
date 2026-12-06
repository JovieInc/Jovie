import { describe, expect, it } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';
import {
  COMPANY_FUNNEL_STEPS,
  type CompanyMetric,
  type CompanyStateSnapshot,
  REVENUE_CONE_STEPS,
} from '@/lib/ovie/company-state';
import {
  companyBlocker,
  homeConstraint,
  NEXT_STEP_COPY,
} from './company-blocker';

const NOW = new Date('2026-11-08T23:00:00.000Z');

function metric<T>(
  value: T | null,
  status: CompanyMetric<T>['status'] = 'green'
): CompanyMetric<T> {
  return {
    value,
    status,
    observedAt: '2026-11-08T22:55:00.000Z',
    source: 'test',
    sourceRevision: null,
    sourceWindow: '7d',
    freshnessBudgetMs: 60 * 60 * 1000,
    semantics: 'exact',
    confidence: 'high',
  };
}

type Input = Parameters<typeof companyBlocker>[0];

function snapshot(
  overrides: {
    activeConstraint?: string | null;
    funnel?: Partial<
      Record<(typeof COMPANY_FUNNEL_STEPS)[number], number | null>
    >;
    cone?: Partial<
      Record<(typeof REVENUE_CONE_STEPS)[number], 'green' | 'red' | 'unknown'>
    >;
    investigations?: Input['investigations'];
    checkoutRequirements?: readonly {
      readonly id: string;
      readonly label: string;
      readonly owner: string;
      readonly nextAction: string;
      readonly status: string;
    }[];
  } = {}
): Input {
  const funnel = Object.fromEntries(
    COMPANY_FUNNEL_STEPS.map(step => [
      step,
      metric<number>(
        overrides.funnel?.[step] === undefined ? 5 : overrides.funnel[step]
      ),
    ])
  ) as CompanyStateSnapshot['funnel'];
  const certification = Object.fromEntries(
    REVENUE_CONE_STEPS.map(step => {
      const status = overrides.cone?.[step] ?? 'green';
      return [step, metric(status, status)];
    })
  ) as CompanyStateSnapshot['certification'];
  const base: Input = {
    activeConstraint: overrides.activeConstraint ?? null,
    certification,
    funnel,
    generatedAt: '2026-11-08T22:58:00.000Z',
    investigations: overrides.investigations ?? [],
  };
  if (!overrides.checkoutRequirements) return base;
  return {
    ...base,
    sourcePayloads: {
      acquisitionEligibility: {
        requirements: overrides.checkoutRequirements,
      } as NonNullable<Input['sourcePayloads']>['acquisitionEligibility'],
    },
  };
}

describe('companyBlocker', () => {
  it.each([
    ['checkout_payment_entitlement', 'checkout'],
    ['homepage_entry', 'the homepage entry'],
    ['onboarding_auth_claim', 'sign-up and claim'],
    ['activation_dashboard', 'first use after paying'],
  ] as const)(
    'reports the failed check for %s and routes to its evidence',
    (step, name) => {
      const id = `certification:${step}`;
      const blocker = companyBlocker(
        snapshot({
          activeConstraint: id,
          cone: { [step]: 'red' },
          investigations: [
            {
              id,
              firstObservedAt: '2026-11-07T10:00:00.000Z',
              cause: 'product_failure',
            } as Input['investigations'][number],
          ],
        }),
        NOW
      );
      expect(blocker).toMatchObject({
        id,
        kind: 'certification',
        tone: 'bad',
        text: `The latest available certification report for ${name} shows a failed check. See Certifications for details.`,
        detailsHref: APP_ROUTES.ADMIN_CERTIFICATIONS,
        nextAction: 'Review the failed check before assessing impact.',
      });
    }
  );

  it('attributes a public-profile certification failure without claiming product impact', () => {
    const blocker = companyBlocker(
      snapshot({
        activeConstraint: 'certification:public_profile',
        cone: { public_profile: 'red' },
      }),
      NOW
    );
    expect(blocker).toMatchObject({
      id: 'certification:public_profile',
      kind: 'certification',
      tone: 'bad',
      text: 'The latest available public profile certification report shows a failed check. See Certifications for details.',
      detailsHref: APP_ROUTES.ADMIN_CERTIFICATIONS,
      observedAt: '2026-11-08T22:58:00.000Z',
    });
  });

  it('keeps unknown profile certification evidence neutral', () => {
    const blocker = companyBlocker(
      snapshot({
        activeConstraint: 'certification:public_profile',
        cone: { public_profile: 'unknown' },
      }),
      NOW
    );
    expect(blocker).toMatchObject({
      tone: 'warn',
      text: 'Public profile certification is not confirmed. See Certifications for the latest evidence.',
    });
  });

  it('warns, not fails, when a certification is only stale or unknown', () => {
    const blocker = companyBlocker(
      snapshot({
        activeConstraint: 'certification:checkout_payment_entitlement',
        cone: { checkout_payment_entitlement: 'unknown' },
      }),
      NOW
    );
    expect(blocker?.tone).toBe('warn');
    // Unknown evidence is not a failure: it must not claim nobody can pay.
    expect(blocker?.text).toBe(
      "Checkout isn't fully measured yet, so we can't confirm anyone can pay"
    );
  });

  it('names the first non-green checkout cone requirement instead of generic measurement copy', () => {
    const blocker = companyBlocker(
      snapshot({
        activeConstraint: 'certification:checkout_payment_entitlement',
        cone: { checkout_payment_entitlement: 'unknown' },
        investigations: [
          {
            id: 'certification:checkout_payment_entitlement',
            firstObservedAt: '2026-11-07T10:00:00.000Z',
            cause: 'missing_instrumentation',
            nextAction: 'agent runbook jargon',
          } as Input['investigations'][number],
        ],
        checkoutRequirements: [
          {
            id: 'selected_rail',
            label: 'A currently supported commerce rail is selected',
            owner: 'commerce capability decision (JOV-8215)',
            nextAction:
              'Refresh the support matrix and select a rail backed by current provider-access evidence.',
            status: 'unknown',
          },
          {
            id: 'offer_checkout',
            label:
              'The $12 Pro offer is current and checkout is gated correctly',
            owner: 'billing (M2 revenue-path canary, JOV-6439)',
            nextAction: 'Repair the $12 price option.',
            status: 'green',
          },
        ],
      }),
      NOW
    );
    expect(blocker?.nextAction).toBe(
      'A currently supported commerce rail is selected. Refresh the support matrix and select a rail backed by current provider-access evidence. Owner: commerce capability decision (JOV-8215). See Certifications.'
    );
    expect(blocker?.detailsHref).toBe(APP_ROUTES.ADMIN_CERTIFICATIONS);
    expect(blocker?.nextAction).not.toBe(
      NEXT_STEP_COPY.missing_instrumentation
    );
  });

  it('calls green evidence past its budget out of date, not failing', () => {
    const blocker = companyBlocker(
      snapshot({
        activeConstraint: 'certification:checkout_payment_entitlement',
      }),
      new Date('2026-11-09T05:00:00.000Z')
    );
    expect(blocker?.tone).toBe('warn');
    expect(blocker?.text).toBe(
      "Checkout's certification is out of date, so we can't confirm anyone can pay"
    );
  });

  it('names a funnel drop with the step before it', () => {
    const id = 'funnel:claim_attempted';
    const blocker = companyBlocker(
      snapshot({
        activeConstraint: id,
        funnel: { claim_shown: 12, claim_attempted: 0, paid: 0 },
        investigations: [
          { id, cause: 'product_failure' } as Input['investigations'][number],
        ],
      }),
      NOW
    );
    expect(blocker).toMatchObject({
      kind: 'funnel',
      tone: 'bad',
      text: '12 claim prompts shown this week, but no claim attempts',
      detailsHref: APP_ROUTES.ADMIN_GROWTH,
      nextAction:
        'People are dropping off here. Ovie is tracing where they leave.',
    });
  });

  it('names the first measured zero, not a step that was never instrumented', () => {
    const blocker = companyBlocker(
      snapshot({
        activeConstraint: 'funnel:claim_shown',
        funnel: { claim_shown: null, checkout_started: 0, paid: 0 },
      }),
      NOW
    );
    expect(blocker).toMatchObject({
      id: 'funnel:checkout_started',
      text: '5 checkout views this week, but no checkout starts',
    });
  });

  it('leaves Home to shipping health when only an unmeasured step stands and revenue is flowing', () => {
    expect(
      companyBlocker(
        snapshot({
          activeConstraint: 'funnel:claim_shown',
          funnel: { claim_shown: null, paid: 2 },
        }),
        NOW
      )
    ).toBeNull();
  });

  it('never reads as clear when paid signups are unmeasured', () => {
    const blocker = companyBlocker(
      snapshot({
        activeConstraint: 'funnel:claim_shown',
        funnel: { claim_shown: null, paid: null },
      }),
      NOW
    );
    expect(blocker).toMatchObject({ id: 'funnel:paid', tone: 'warn' });
    expect(blocker?.text).toBe(
      "Paid signups aren't measured yet, so the funnel can't say where it stops"
    );
  });

  it('does not read an all-zero funnel with nothing paid as clear', () => {
    const zero = Object.fromEntries(
      COMPANY_FUNNEL_STEPS.map(step => [step, 0])
    );
    const blocker = companyBlocker(snapshot({ funnel: zero }), NOW);
    expect(blocker).toMatchObject({
      id: 'funnel:visits',
      text: 'No real visits this week',
    });
  });

  it('is clear when nothing is active and signups are being paid', () => {
    expect(companyBlocker(snapshot({ funnel: { paid: 1 } }), NOW)).toBeNull();
  });

  it('carries the matching investigation so Home can say since when and what is next', () => {
    const blocker = companyBlocker(
      snapshot({
        activeConstraint: 'certification:public_profile',
        cone: { public_profile: 'red' },
        investigations: [
          {
            id: 'certification:public_profile',
            firstObservedAt: '2026-11-07T10:00:00.000Z',
            cause: 'product_failure',
            nextAction:
              'Trace the affected cohort through x; separate abandonment, UI, technical, identity, eligibility, and event loss.',
          } as Input['investigations'][number],
        ],
      }),
      NOW
    );
    expect(blocker?.since).toBe('2026-11-07T10:00:00.000Z');
    expect(blocker?.nextAction).toBe(NEXT_STEP_COPY.product_failure);
  });

  it('says what is next in founder words for every reason code, never agent runbook jargon', () => {
    const causes = [
      'analytics_event_loss',
      'failed_persistence',
      'failed_reader',
      'failed_scheduler',
      'missing_instrumentation',
      'product_failure',
      'stale_evidence',
    ] as const;
    expect(Object.keys(NEXT_STEP_COPY).sort()).toEqual([...causes].sort());
    for (const cause of causes) {
      const blocker = companyBlocker(
        snapshot({
          activeConstraint: 'certification:public_profile',
          cone: { public_profile: 'unknown' },
          investigations: [
            {
              id: 'certification:public_profile',
              firstObservedAt: '2026-11-07T10:00:00.000Z',
              cause,
              nextAction:
                'Repair the existing acquisition-eligibility detector or reader and persist a source-bound receipt.',
            } as Input['investigations'][number],
          ],
        }),
        NOW
      );
      expect(blocker?.nextAction).toBe(NEXT_STEP_COPY[cause]);
      expect(blocker?.nextAction).not.toMatch(
        /detector|receipt|producer|reader|source-bound|persist|instrument/i
      );
    }
  });

  it('ignores an id it cannot name', () => {
    expect(
      companyBlocker(snapshot({ activeConstraint: 'mystery:thing' }), NOW)
    ).toBeNull();
  });
});

describe('homeConstraint', () => {
  const shipping = {
    tone: 'warn' as const,
    text: 'Shipping data is disconnected',
  };

  it('leads with the revenue blocker over shipping health', () => {
    const revenue = companyBlocker(
      snapshot({
        activeConstraint: 'certification:public_profile',
        cone: { public_profile: 'red' },
      }),
      NOW
    );
    expect(homeConstraint(revenue, shipping)).toEqual({
      tone: 'bad',
      text: revenue?.text,
      detailsHref: APP_ROUTES.ADMIN_CERTIFICATIONS,
    });
  });

  it('falls back to shipping health only when no revenue blocker is known', () => {
    expect(homeConstraint(null, shipping)).toBe(shipping);
    expect(homeConstraint(null, null)).toBeNull();
  });
});
