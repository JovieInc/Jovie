/** Contacts workspace Insights tab (`?tab=insights`) visual capture. */
export const CONTACTS_INSIGHTS_CAPTURE_ROUTE = '/app/contacts?tab=insights';

export const CONTACTS_INSIGHTS_CAPTURE_FILES = new Set([
  'apps/web/app/app/(shell)/insights/page.tsx',
  'apps/web/components/features/dashboard/audience/AudienceInsightsView.tsx',
  'apps/web/components/features/dashboard/audience/AudienceInsightsView.stories.tsx',
  'apps/web/lib/audience/workspace-navigation.ts',
]);

export async function prepareContactsInsightsCapture(
  page,
  { timeout = 30_000 } = {}
) {
  const visible = locator => locator.filter({ visible: true }).first();
  await visible(page.getByTestId('audience-insights-workspace')).waitFor({
    state: 'visible',
    timeout,
  });
  await visible(page.getByTestId('stat-profile-views')).waitFor({
    state: 'visible',
    timeout,
  });
  return { state: 'contacts-insights-analytics' };
}
