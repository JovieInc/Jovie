/** Contacts workspace Insights tab (`?tab=insights`) visual capture. */
export const CONTACTS_INSIGHTS_CAPTURE_ROUTE = '/app/contacts?tab=insights';

export const CONTACTS_INSIGHTS_CAPTURE_FILES = new Set([
  'apps/web/app/app/(shell)/insights/page.tsx',
  'apps/web/components/features/dashboard/insights/InsightActions.tsx',
  'apps/web/components/features/dashboard/insights/InsightCard.tsx',
  'apps/web/components/features/dashboard/insights/InsightsPanel.tsx',
  'apps/web/components/features/dashboard/audience/AudienceInsightsView.tsx',
  'apps/web/components/features/dashboard/audience/AudienceInsightsView.stories.tsx',
  'apps/web/components/features/dashboard/dashboard-analytics/DashboardAnalytics.tsx',
  'apps/web/components/features/dashboard/dashboard-analytics/DashboardAnalytics.stories.tsx',
  'apps/web/lib/audience/workspace-navigation.ts',
]);

const FIXTURE_ID = 'contacts-insights-populated-v1';
const FIXTURE_MODE = 'secretless-synthetic';
const CONTRACT = 'analytics.evidence-receipt/v1';
const WINDOW = Object.freeze({
  start: '2026-01-01T00:00:00.000Z',
  end: '2026-01-08T00:00:00.000Z',
  hours: 168,
  timezone: 'UTC',
});
const MEASUREMENTS = [
  ['profile_views', 'stat-profile-views', 120, 'measured', 'daily_bucket'],
  ['unique_users', 'stat-unique-users', 48, 'measured', 'member_snapshot'],
  ['subscribers', 'stat-subscribers', 0, 'measured_zero', 'event'],
];
const RANKINGS = [
  ['Berlin', 11],
  ['instagram.com', 9],
  ['Listen Link', 5],
  ['iOS', 5],
];
const fixtures = new WeakMap();

export async function seedInsights(
  page,
  target,
  persona,
  sourceSha,
  mode = FIXTURE_MODE
) {
  if (
    `${target.pathname}${target.search}` !== CONTACTS_INSIGHTS_CAPTURE_ROUTE ||
    mode !== FIXTURE_MODE ||
    persona !== 'creator-ready'
  ) {
    return;
  }
  if (
    target.protocol !== 'http:' ||
    !['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname)
  ) {
    return;
  }
  if (!/^[0-9a-f]{40}$/i.test(sourceSha)) {
    throw new Error('Contacts Insights fixture requires an exact source SHA.');
  }

  const metrics = MEASUREMENTS.map(
    ([metric, , value, availability, grain]) => ({
      contract_version: CONTRACT,
      metric,
      value,
      availability,
      grain,
      window: WINDOW,
      source: FIXTURE_ID,
      scope: { profileId: 'synthetic-contacts-insights' },
      definition_version: 'fixture-v1',
      definition: 'Synthetic observation for Contacts Insights capture.',
      unit: 'count',
      as_of: WINDOW.end,
      computed_at: WINDOW.end,
      from_cache: false,
      limitations: grain === 'daily_bucket' ? ['source_grain_daily'] : [],
      limitation_detail: '',
    })
  );
  const fixture = {
    fulfilled: false,
    receipt: {
      id: FIXTURE_ID,
      mode,
      sourceRevision: sourceSha,
      fixtureRevision: sourceSha,
      range: '7d',
      view: 'full',
      window: WINDOW,
      metrics: metrics.map(({ metric, value, availability }) => ({
        metric,
        value,
        availability,
      })),
    },
  };
  fixtures.set(page, fixture);
  await page.route(
    url =>
      url.origin === target.origin &&
      url.pathname === '/api/dashboard/analytics' &&
      url.searchParams.size === 2 &&
      url.searchParams.get('range') === '7d' &&
      url.searchParams.get('view') === 'full',
    async request => {
      if (request.request().method() !== 'GET') {
        await request.fallback();
        return;
      }
      await request.fulfill({
        json: {
          ...Object.fromEntries(
            metrics.map(({ metric, value }) => [metric, value])
          ),
          evidence: {
            contract_version: CONTRACT,
            window: WINDOW,
            as_of: WINDOW.end,
            computed_at: WINDOW.end,
            from_cache: false,
            metrics,
          },
          top_cities: [{ city: RANKINGS[0][0], count: RANKINGS[0][1] }],
          top_countries: [{ country: 'DE', count: RANKINGS[0][1] }],
          top_referrers: [{ referrer: RANKINGS[1][0], count: RANKINGS[1][1] }],
          top_links: [
            { id: 'synthetic-listen', url: 'listen', clicks: RANKINGS[2][1] },
          ],
          top_operating_systems: [
            { os: RANKINGS[3][0], count: RANKINGS[3][1] },
          ],
        },
      });
      fixture.fulfilled = true;
    }
  );
}

export async function prepareContactsInsightsCapture(
  page,
  { timeout = 30_000 } = {}
) {
  const visible = locator => locator.filter({ visible: true }).first();
  const workspace = visible(page.getByTestId('audience-insights-workspace'));
  await workspace.waitFor({
    state: 'visible',
    timeout,
  });
  const settled = workspace.locator(
    '[data-analytics-outcome]:not([data-analytics-outcome="loading"])'
  );
  await settled.waitFor({
    state: 'visible',
    timeout,
  });
  const analyticsOutcome = await settled.getAttribute('data-analytics-outcome');
  if (analyticsOutcome !== 'populated') {
    throw new Error(
      `Contacts Insights capture expected populated analytics, received ${analyticsOutcome}.`
    );
  }
  const fixture = fixtures.get(page);
  if (!fixture?.fulfilled) {
    throw new Error(
      'Contacts Insights capture is missing its synthetic analytics response.'
    );
  }
  const expectVisible = locator =>
    locator.waitFor({ state: 'visible', timeout });
  await expectVisible(workspace.getByText('Last 7 days', { exact: true }));
  for (const [, testId, value] of MEASUREMENTS) {
    await expectVisible(
      workspace.getByTestId(testId).getByText(String(value), { exact: true })
    );
  }
  for (const [label, count] of RANKINGS) {
    const row = workspace.getByRole('listitem').filter({
      has: page.getByText(label, { exact: true }),
    });
    await expectVisible(row.getByText(String(count), { exact: true }));
  }
  return {
    state: 'contacts-insights-analytics',
    analyticsOutcome,
    analyticsFixture: fixture.receipt,
  };
}

export function hasContactsInsightsCaptureState(observed) {
  const fixture = observed?.analyticsFixture;
  return (
    observed?.state === 'contacts-insights-analytics' &&
    observed.analyticsOutcome === 'populated' &&
    fixture?.id === FIXTURE_ID &&
    fixture.mode === FIXTURE_MODE &&
    /^[0-9a-f]{40}$/i.test(fixture.sourceRevision) &&
    fixture.sourceRevision === fixture.fixtureRevision &&
    fixture.range === '7d' &&
    fixture.view === 'full' &&
    fixture.window?.start === WINDOW.start &&
    fixture.window.end === WINDOW.end &&
    fixture.window.hours === WINDOW.hours &&
    fixture.window.timezone === WINDOW.timezone &&
    fixture.metrics?.length === MEASUREMENTS.length &&
    MEASUREMENTS.every(([metric, , value, availability], index) => {
      const observedMetric = fixture.metrics[index];
      return (
        observedMetric?.metric === metric &&
        observedMetric.value === value &&
        observedMetric.availability === availability
      );
    })
  );
}
