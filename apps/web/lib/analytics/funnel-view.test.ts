import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FounderFunnelData } from '@/lib/admin/types';
import type { DashboardAnalyticsResponse } from '@/types/analytics';
import {
  buildEvidenceReceiptSet,
  buildMetricReceipt,
  resolveEvidenceWindow,
} from './evidence-receipt';
import {
  audienceFunnelView,
  founderFunnelView,
  requestedOpsFunnel,
} from './funnel-view';

describe('funnel view', () => {
  it('routes read requests without taking over operating instructions or other named funnels', () => {
    expect(requestedOpsFunnel('Show the Golden Path')).toBe('golden-path');
    expect(requestedOpsFunnel('What is our current bottleneck?')).toBe(
      'golden-path'
    );
    expect(requestedOpsFunnel('Show onboarding conversion rates')).toBe(
      'customer'
    );
    expect(requestedOpsFunnel('Show the audience funnel')).toBeNull();
    expect(
      requestedOpsFunnel('Show the Golden Path and fix the bottleneck')
    ).toBeNull();
  });

  it('labels audience ratios with a measured denominator and suppresses small or unavailable bases', () => {
    const analytics = {
      profile_views: 120,
      unique_users: 48,
      subscribers: 12,
    } as DashboardAnalyticsResponse;
    expect(audienceFunnelView(analytics, '30d').stages[2].rate).toBe('25%');
    expect(
      audienceFunnelView({ ...analytics, unique_users: 12 }, '30d').stages[2]
        .rate
    ).toBeUndefined();
    expect(
      audienceFunnelView(undefined, '30d').stages.every(
        stage => stage.status === 'unknown'
      )
    ).toBe(true);
  });

  it('does not show a legacy zero when the analytics receipt says the metric is unavailable', () => {
    const rangeEnd = new Date('2026-11-25T00:00:00.000Z');
    const context = {
      profileId: 'test-profile',
      rangeEnd,
      computedAt: rangeEnd,
    };
    const window = resolveEvidenceWindow(rangeEnd, null);
    const analytics = {
      profile_views: 0,
      unique_users: 20,
      subscribers: 0,
      top_cities: [],
      top_countries: [],
      top_referrers: [],
      evidence: buildEvidenceReceiptSet(
        [
          buildMetricReceipt(
            {
              metric: 'profile_views',
              availability: 'unavailable',
              value: 0,
              grain: 'daily_bucket',
            },
            context,
            window
          ),
          buildMetricReceipt(
            {
              metric: 'subscribers',
              availability: 'measured_zero',
              value: 0,
              grain: 'event',
            },
            context,
            window
          ),
        ],
        context
      ),
    } satisfies DashboardAnalyticsResponse;

    expect(audienceFunnelView(analytics, '30d').stages).toMatchObject([
      { id: 'views', status: 'unknown' },
      { id: 'visitors', status: 'measured', count: 20 },
      { id: 'subscribers', status: 'measured', count: 0 },
    ]);
  });
});

const NOW_ISO = '2026-11-25T00:00:00.000Z';

describe('founderFunnelView', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(NOW_ISO));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function founderFunnel(
    counts: readonly number[],
    rates: readonly (number | null)[]
  ): FounderFunnelData {
    return {
      timeRange: '30d',
      biggestDropOffKey: null,
      errors: [],
      observedAt: NOW_ISO,
      definitionVersion: 'founder-funnel.v3',
      stages: [
        'onboarding_chats',
        'accounts_created',
        'profile_claimed',
        'onboarding_complete',
        'paid',
      ].map((key, index) => ({
        key,
        label: key,
        description: '',
        count: counts[index] ?? 0,
        conversionRate: rates[index] ?? null,
        dropOff: null,
        identifiable: index > 0,
        drillDownHref: null,
      })),
    };
  }

  it('uses only the producer rate even when unrelated raw counts are lower', () => {
    const view = founderFunnelView(
      founderFunnel([3255, 50, 40, 35, 3], [null, null, 0.5, null, null])
    );
    expect(view.stages.map(stage => stage.rate)).toEqual([
      undefined,
      undefined,
      '50%',
      undefined,
      undefined,
    ]);
    expect(view.stages[0].count).toBe(3255);
    expect(view.stages[3]).toMatchObject({
      status: 'measured',
      count: 35,
      detail: 'Conversion not measured for this step.',
    });
  });

  it('distinguishes verified zero from unknown and preserves small base suppression', () => {
    const view = founderFunnelView(
      founderFunnel([3255, 50, 0, 0, 0], [null, null, 0, null, null])
    );
    expect(view.stages[2]).toMatchObject({
      status: 'measured',
      count: 0,
      rate: '0%',
    });
    expect(view.stages[3]).toMatchObject({
      status: 'measured',
      count: 0,
      detail: 'Conversion not measured for this step.',
    });
    expect(view.stages[3].rate).toBeUndefined();

    const smallBase = founderFunnelView(
      founderFunnel([3255, 1, 0, 0, 0], [null, null, 0, null, null])
    );
    expect(smallBase.stages[2]).toMatchObject({
      status: 'measured',
      count: 0,
      detail: 'Rate hidden because the comparable cohort is small.',
    });
    expect(smallBase.stages[2].rate).toBeUndefined();
  });

  it('does not use a historical, stale, or unavailable read as current evidence', () => {
    const initial = founderFunnel(
      [3255, 50, 40, 20, 0],
      [null, null, 0.8, null, null]
    );
    const stale = founderFunnelView({
      ...initial,
      observedAt: '2020-01-01T00:00:00Z',
    });
    expect(stale.stages[2]).toMatchObject({ status: 'stale', count: 40 });
    expect(stale.stages[2].rate).toBeUndefined();

    const { observedAt: _, ...historical } = initial;
    for (const data of [historical, { ...initial, errors: ['unavailable'] }]) {
      const view = founderFunnelView(data);
      expect(view.stages.every(stage => stage.status === 'unknown')).toBe(true);
      expect(view.stages[2].count).toBeUndefined();
      expect(view.stages[2].rate).toBeUndefined();
    }
  });
});
