import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { DashboardAnalyticsResponse } from '@/types/analytics';
import type { InsightResponse } from '@/types/insights';
import {
  buildInsightKpis,
  hasInsightsOverviewData,
  InsightsOverview,
  litCities,
} from './InsightsOverview';

const empty: DashboardAnalyticsResponse = {
  profile_views: 0,
  top_cities: [],
  top_countries: [],
  top_referrers: [],
};

function insight(title: string, description = ''): InsightResponse {
  return {
    id: title,
    insightType: 'geographic_distribution',
    category: 'geographic',
    priority: 'high',
    title,
    description,
    actionSuggestion: null,
    confidence: '0.9',
    status: 'active',
    periodStart: '2026-11-01',
    periodEnd: '2026-11-30',
    createdAt: '2026-12-01',
    expiresAt: '2026-12-31',
  } as InsightResponse;
}

describe('InsightsOverview', () => {
  it('renders nothing when there is no real data', () => {
    const { container } = render(
      <InsightsOverview analytics={empty} insights={[]} />
    );
    expect(container).toBeEmptyDOMElement();
    expect(hasInsightsOverviewData(empty)).toBe(false);
    expect(hasInsightsOverviewData(null)).toBe(false);
  });

  it('hides KPIs whose metric is missing instead of showing zeros or placeholders', () => {
    const kpis = buildInsightKpis({
      ...empty,
      unique_users: 120,
      subscribers: 9,
    });
    expect(kpis.map(k => k.id)).toEqual(['visitors', 'signups']);
    expect(
      buildInsightKpis({ ...empty, unique_users: 0, subscribers: 3 })
    ).toEqual([]);
  });

  it('lights only the city an insight names', () => {
    expect([
      ...litCities(['Berlin', 'Austin'], [insight('Berlin is growing fast')]),
    ]).toEqual(['Berlin']);

    render(
      <InsightsOverview
        analytics={{
          ...empty,
          top_cities: [
            { city: 'Berlin', count: 40 },
            { city: 'Austin', count: 20 },
          ],
        }}
        insights={[insight('Berlin is growing fast')]}
      />
    );
    const rows = screen
      .getByTestId('insights-top-cities')
      .querySelectorAll('li');
    expect(rows[0]).toHaveAttribute('data-city-lit', 'true');
    expect(rows[1]).toHaveAttribute('data-city-lit', 'false');
  });

  it('draws sources as one stacked bar only when referrers exist', () => {
    const { rerender } = render(
      <InsightsOverview
        analytics={{
          ...empty,
          unique_users: 5,
          top_referrers: [
            { referrer: 'instagram.com', count: 3 },
            { referrer: 'direct', count: 1 },
          ],
        }}
        insights={[]}
      />
    );
    expect(screen.getByTestId('insights-sources')).toHaveTextContent(
      'instagram.com'
    );
    expect(screen.queryByTestId('insights-top-cities')).toBeNull();
    rerender(
      <InsightsOverview
        analytics={{ ...empty, unique_users: 5 }}
        insights={[]}
      />
    );
    expect(screen.queryByTestId('insights-sources')).toBeNull();
  });
});
