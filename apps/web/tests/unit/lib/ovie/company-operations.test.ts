import { describe, expect, it } from 'vitest';
import { deriveOvieCompanyOverview } from '@/lib/ovie/company-operations';
import type { HudMetrics } from '@/types/hud';

const NOW = Date.parse('2026-08-22T18:01:00.000Z');

function buildMetrics(
  overrides: Partial<HudMetrics['overview']> = {}
): HudMetrics {
  return {
    overview: {
      mrrUsd: 5200,
      activeSubscribers: 42,
      balanceUsd: 100_000,
      burnRateUsd: 30_000,
      runwayMonths: 4,
      weeklyRecurringRunRateUsd: 1200,
      defaultStatus: 'alive',
      defaultStatusDetail: 'Runway covers the profitability horizon.',
      financialDataAvailable: true,
      ...overrides,
    },
    sources: {
      stripe: {
        key: 'stripe',
        label: 'Stripe',
        state: 'ok',
        fetchedAtIso: '2026-08-22T18:00:00.000Z',
        errorMessage: null,
        dashboardUrl: 'https://dashboard.stripe.com/',
        configureUrl: null,
        nextStep: null,
      },
      mercury: {
        key: 'mercury',
        label: 'Mercury',
        state: 'ok',
        fetchedAtIso: '2026-08-22T18:00:00.000Z',
        errorMessage: null,
        dashboardUrl: 'https://app.mercury.com/',
        configureUrl: null,
        nextStep: null,
      },
    },
    aiOps: {
      counts: {
        blocked: 0,
        failed: 0,
      },
    },
    generatedAtIso: '2026-08-22T18:00:00.000Z',
  } as HudMetrics;
}

describe('deriveOvieCompanyOverview', () => {
  it('returns exactly the three default CEO answers in invariant order', () => {
    const overview = deriveOvieCompanyOverview(buildMetrics(), NOW);

    expect(overview.metrics.map(metric => metric.id)).toEqual([
      'company-survival',
      'primary-outcome',
      'dogfood-receipts',
    ]);
    expect(overview.metrics[0]).toMatchObject({
      value: 'Alive',
      state: 'fresh',
      owner: 'Summer',
    });
    expect(overview.metrics[0].detail).toContain('7-day outflow pace');
    expect(overview.metrics[0].detail).toContain(
      'weekly recurring revenue run rate'
    );
  });

  it('does not invent a week-over-week result or count merges as dogfood', () => {
    const overview = deriveOvieCompanyOverview(buildMetrics(), NOW);

    expect(overview.metrics[1]).toMatchObject({
      value: 'Not Measured',
      state: 'disconnected',
      observedAt: 'Not observed',
    });
    expect(overview.metrics[2]).toMatchObject({
      value: 'Not Measured',
      state: 'disconnected',
    });
    expect(overview.metrics[2].detail).toContain(
      'Merges, green CI, and deploys do not count'
    );
  });

  it('measures week-over-week MRR net of churn from the Stripe baseline', () => {
    const growth = deriveOvieCompanyOverview(
      buildMetrics({
        mrrWowPct: 4,
        mrrWowDeltaUsd: 200,
        weekAgo: { mrrUsd: 5000, activeSubscribers: 40 },
      }),
      NOW
    ).metrics[1];
    expect(growth).toMatchObject({
      value: '+$200 MRR (+4.0%)',
      state: 'fresh',
      drillDownLabel: 'Inspect Stripe',
    });
    expect(growth.detail).toContain('+2 WoW');

    const decline = deriveOvieCompanyOverview(
      buildMetrics({
        mrrWowPct: -3.7037,
        mrrWowDeltaUsd: -200,
        weekAgo: { mrrUsd: 5400, activeSubscribers: 44 },
      }),
      NOW
    ).metrics[1];
    expect(decline.value).toBe('-$200 MRR (-3.7%)');
    expect(decline.detail).toContain('(-2 WoW)');

    const single = deriveOvieCompanyOverview(
      buildMetrics({
        activeSubscribers: 1,
        mrrWowDeltaUsd: 0,
        weekAgo: { mrrUsd: 5200, activeSubscribers: 1 },
      }),
      NOW
    ).metrics[1];
    expect(single.detail).toContain('1 paying subscriber (+0 WoW)');

    const fromZero = deriveOvieCompanyOverview(
      buildMetrics({
        mrrUsd: 0,
        activeSubscribers: 0,
        mrrWowDeltaUsd: 0,
        weekAgo: { mrrUsd: 0, activeSubscribers: 0 },
      }),
      NOW
    ).metrics[1];
    expect(fromZero.value).toBe('+$0 MRR');
  });

  it('never shows a week-over-week number when Stripe is not readable', () => {
    const metrics = buildMetrics({
      weekAgo: { mrrUsd: 5000, activeSubscribers: 40 },
    });
    metrics.sources.stripe = {
      ...metrics.sources.stripe,
      state: 'unauthorized',
    };
    expect(deriveOvieCompanyOverview(metrics, NOW).metrics[1]).toMatchObject({
      value: 'Not Measured',
      state: 'unauthorized',
    });
  });

  it('fails closed when Mercury burn is degraded instead of displaying zero', () => {
    const metrics = buildMetrics({
      burnRateUsd: 0,
      runwayMonths: null,
      defaultStatus: 'unknown',
      financialDataAvailable: false,
      defaultStatusDetail:
        'Cannot calculate status: Mercury transaction window unavailable.',
    });
    metrics.sources.mercury = {
      ...metrics.sources.mercury,
      state: 'degraded',
      errorMessage: 'Mercury transaction window timed out.',
    };

    const overview = deriveOvieCompanyOverview(metrics, NOW);

    expect(overview.metrics[0]).toMatchObject({
      value: 'Unknown',
      state: 'degraded',
    });
    expect(overview.metrics[0].detail).not.toContain('$0 7-day outflow');
  });

  it('surfaces source authorization failures explicitly', () => {
    const metrics = buildMetrics({
      financialDataAvailable: false,
      defaultStatus: 'unknown',
    });
    metrics.sources.stripe = {
      ...metrics.sources.stripe,
      state: 'unauthorized',
      errorMessage: 'Stripe API error (401): unauthorized',
    };

    expect(deriveOvieCompanyOverview(metrics, NOW).metrics[0].state).toBe(
      'unauthorized'
    );
  });

  it('does not present configuration checks as financial observations', () => {
    const metrics = buildMetrics({
      financialDataAvailable: false,
      defaultStatus: 'unknown',
    });
    metrics.sources.mercury = {
      ...metrics.sources.mercury,
      state: 'not_configured',
    };

    expect(deriveOvieCompanyOverview(metrics, NOW).metrics[0]).toMatchObject({
      state: 'disconnected',
      observedAt: 'Not observed',
      freshnessDeadline: 'Not declared — source disconnected',
    });
  });

  it('uses fail-closed severity instead of source order for contradictions', () => {
    const metrics = buildMetrics({
      financialDataAvailable: false,
      defaultStatus: 'unknown',
    });
    metrics.sources.stripe = {
      ...metrics.sources.stripe,
      fetchedAtIso: '2026-08-22T17:50:00.000Z',
    };
    metrics.sources.mercury = {
      ...metrics.sources.mercury,
      state: 'unauthorized',
      errorMessage: 'Mercury API error (403): forbidden',
    };

    expect(deriveOvieCompanyOverview(metrics, NOW).metrics[0].state).toBe(
      'unauthorized'
    );
  });

  it.each(['invalid', '2026-08-22T18:02:00.000Z'])(
    'does not treat an invalid or future observation timestamp as fresh: %s',
    fetchedAtIso => {
      const metrics = buildMetrics();
      metrics.sources.stripe = {
        ...metrics.sources.stripe,
        fetchedAtIso,
      };

      const survival = deriveOvieCompanyOverview(metrics, NOW).metrics[0];
      expect(survival.state).toBe('unknown');
      expect(survival.observedAt).toBe(
        fetchedAtIso === 'invalid' ? 'Unknown' : '2026-08-22T18:00:00.000Z'
      );
      expect(survival.freshnessDeadline).toBe(
        fetchedAtIso === 'invalid' ? 'Unknown' : '2026-08-22T18:05:00.000Z'
      );
    }
  );

  it('fails closed when the aggregate generation timestamp is invalid', () => {
    const metrics = buildMetrics();
    metrics.generatedAtIso = 'invalid';

    expect(deriveOvieCompanyOverview(metrics).metrics[0].state).toBe('unknown');
  });

  it.each([
    { blocked: 1, failed: 0, expected: '1 blocked or failed execution item' },
    { blocked: 1, failed: 1, expected: '2 blocked or failed execution items' },
  ])(
    'surfaces execution exceptions without counting them as ships',
    testCase => {
      const base = buildMetrics();
      const metrics: HudMetrics = {
        ...base,
        aiOps: {
          ...base.aiOps,
          counts: {
            ...base.aiOps.counts,
            blocked: testCase.blocked,
            failed: testCase.failed,
          },
        },
      };

      const shipping = deriveOvieCompanyOverview(metrics, NOW).metrics[2];
      expect(shipping.state).toBe('disconnected');
      expect(shipping.value).toBe('Not Measured');
      expect(shipping.detail).toContain(testCase.expected);
    }
  );

  it('keeps stale last-known financials visibly stale', () => {
    const metrics = buildMetrics();
    metrics.sources.stripe = {
      ...metrics.sources.stripe,
      fetchedAtIso: '2026-08-22T17:50:00.000Z',
    };

    const survival = deriveOvieCompanyOverview(metrics, NOW).metrics[0];
    expect(survival.value).toBe('Alive');
    expect(survival.state).toBe('stale');
  });
});
