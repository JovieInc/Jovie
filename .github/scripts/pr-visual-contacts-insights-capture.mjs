/** Contacts workspace Insights tab (`?tab=insights`) visual capture. */
export const CONTACTS_INSIGHTS_CAPTURE_ROUTE = '/app/contacts?tab=insights';

export const CONTACTS_INSIGHTS_CAPTURE_FILES = new Set([
  'apps/web/app/app/(shell)/insights/page.tsx',
  'apps/web/components/features/dashboard/audience/AudienceInsightsView.tsx',
  'apps/web/components/features/dashboard/audience/AudienceInsightsView.stories.tsx',
  'apps/web/components/features/dashboard/dashboard-analytics/DashboardAnalytics.tsx',
  'apps/web/components/features/dashboard/dashboard-analytics/DashboardAnalytics.stories.tsx',
  'apps/web/lib/audience/workspace-navigation.ts',
]);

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
  return { state: 'contacts-insights-analytics', analyticsOutcome };
}
